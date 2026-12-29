import { DBOS } from '@dbos-inc/dbos-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { harnessWebOrigin } from '#src/auth/__tests__/support/service-account-harness.ts';
import { FailingLiveEvents } from '#src/live/__tests__/support/failing-live-events.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { ServedWorkspaces } from '#src/workspaces/__tests__/support/served-workspaces.ts';
import {
  testBriefingModels,
  testBudgetDefaults,
} from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import type { WorkspaceSettingOverridesInUsd } from '#src/workspaces/contracts/workspace-settings.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const url = '/api/workspaces/settings';

const defaults = {
  briefingMonthlyBudgetUsd:
    testBudgetDefaults.briefingMonthlyBudgetMicroUsd / 1_000_000,
  summaryMonthlyBudgetUsd: 5,
  mentionMonthlyBudgetUsd: 6,
  reviewPickMonthlyBudgetUsd: 10,
  briefingModel: 'gpt-default',
  briefingHours: [7, 9, 12, 17],
  timeZone: 'America/New_York',
};

const noOverrides = {
  briefingMonthlyBudgetUsd: null,
  summaryMonthlyBudgetUsd: null,
  mentionMonthlyBudgetUsd: null,
  reviewPickMonthlyBudgetUsd: null,
  briefingModel: null,
  briefingHours: null,
  timeZone: null,
};

const chosen = {
  ...noOverrides,
  summaryMonthlyBudgetUsd: 12.345678,
  briefingModel: 'gpt-other',
  briefingHours: [8, 16],
  timeZone: 'Europe/London',
};

let served: ServedWorkspaces;
let published: LiveEvent[];

beforeEach(async () => {
  const liveEvents = new InProcessLiveEvents();
  published = [];
  liveEvents.subscribe((event) => published.push(event));
  served = await ServedWorkspaces.start({ liveEvents });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await served.app.close();
});

const callerPropsSchema = z.object({ cookie: z.string() });

class Caller {
  private readonly cookie: string;

  constructor(input: z.input<typeof callerPropsSchema>) {
    this.cookie = callerPropsSchema.parse(input).cookie;
  }

  read() {
    return served.app.inject({
      method: 'GET',
      url,
      headers: { cookie: this.cookie },
    });
  }

  write(payload: WorkspaceSettingOverridesInUsd) {
    return served.app.inject({
      method: 'PUT',
      url,
      headers: { cookie: this.cookie, origin: harnessWebOrigin },
      payload,
    });
  }

  static owner(): Caller {
    return new Caller({ cookie: served.ada.cookie });
  }

  static async member(): Promise<Caller> {
    return new Caller({
      cookie: await served.accounts.signIn({ email: 'alan@example.com' }),
    });
  }

  static async inNoWorkspace(): Promise<Caller> {
    return new Caller({
      cookie: await served.accounts.signIn({
        email: 'hopper@example.com',
        inNoWorkspace: true,
      }),
    });
  }

  static async otherWorkspaceOwner(): Promise<Caller> {
    const email = 'hopper@example.com';
    const cookie = await served.accounts.signIn({ email, inNoWorkspace: true });
    const workspace = await served.accounts.workspaces.create({
      name: 'Nanoseconds',
      ownerUserId: served.accounts.personIdOf({ email }),
    });
    await served.accounts.auth.identity.switchWorkspace({
      headers: new Headers({ cookie }),
      workspaceId: workspace.id,
    });
    return new Caller({ cookie });
  }
}

describe('GET /api/workspaces/settings', () => {
  it('gives an owner and a member the same view, budgets in USD', async () => {
    const expected = {
      defaults,
      overrides: noOverrides,
      effective: defaults,
      allowedBriefingModels: testBriefingModels,
    };

    for (const caller of [Caller.owner(), await Caller.member()]) {
      const response = await caller.read();

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(expected);
    }
  });

  it('answers 401 when signed out', async () => {
    const response = await served.app.inject({ method: 'GET', url });

    expect(response.statusCode).toBe(401);
  });

  it('answers 409 to someone in no active workspace', async () => {
    const caller = await Caller.inNoWorkspace();

    const response = await caller.read();

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'NO_ACTIVE_WORKSPACE' });
  });
});

describe('PUT /api/workspaces/settings', () => {
  it('saves an owner’s overrides and answers the fresh view', async () => {
    const response = await Caller.owner().write(chosen);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      defaults,
      overrides: chosen,
      effective: {
        ...defaults,
        summaryMonthlyBudgetUsd: 12.345678,
        briefingModel: 'gpt-other',
        briefingHours: [8, 16],
        timeZone: 'Europe/London',
      },
      allowedBriefingModels: testBriefingModels,
    });
    expect((await Caller.owner().read()).json()).toEqual(response.json());
  });

  it('tells the workspace’s members once', async () => {
    await Caller.owner().write(chosen);

    expect(published).toEqual([
      {
        type: 'workspace.settings-changed',
        audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
        data: { workspaceId: foundingWorkspaceId },
      },
    ]);
  });

  it('clears an override given `null`', async () => {
    await Caller.owner().write(chosen);

    const response = await Caller.owner().write(noOverrides);

    expect(response.json()).toEqual({
      defaults,
      overrides: noOverrides,
      effective: defaults,
      allowedBriefingModels: testBriefingModels,
    });
  });
});

describe('PUT /api/workspaces/settings, refused or unannounced', () => {
  it('refuses a member, and changes nothing', async () => {
    const caller = await Caller.member();

    const response = await caller.write(chosen);

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      code: 'WORKSPACE_PERMISSION_DENIED',
    });
    expect((await caller.read()).json()).toMatchObject({
      overrides: noOverrides,
    });
    expect(published).toEqual([]);
  });

  it('answers 401 when signed out', async () => {
    const response = await served.app.inject({
      method: 'PUT',
      url,
      headers: { origin: harnessWebOrigin },
      payload: chosen,
    });

    expect(response.statusCode).toBe(401);
    expect(published).toEqual([]);
  });

  it('writes another workspace’s owner’s choices to their workspace only', async () => {
    const caller = await Caller.otherWorkspaceOwner();

    const response = await caller.write(chosen);

    expect(response.statusCode).toBe(200);
    expect((await Caller.owner().read()).json()).toMatchObject({
      overrides: noOverrides,
    });
    expect(published).not.toContainEqual(
      expect.objectContaining({
        data: { workspaceId: foundingWorkspaceId },
      }),
    );
  });

  it('keeps the save and logs when the publish fails', async () => {
    const logger = DBOS.logger;
    vi.spyOn(DBOS, 'logger', 'get').mockReturnValue(logger);
    const warn = vi.spyOn(logger, 'warn').mockReturnValue(undefined);
    const liveEvents = new FailingLiveEvents();
    await served.app.close();
    served = await ServedWorkspaces.start({ liveEvents });

    const response = await Caller.owner().write(chosen);

    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({ overrides: chosen });
    expect(liveEvents.attempts).toBe(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(foundingWorkspaceId),
    );
  });
});

describe('PUT /api/workspaces/settings, given a value a workspace cannot hold', () => {
  it.each([
    ['a negative budget', { briefingMonthlyBudgetUsd: -1 }],
    ['a budget too large to store', { mentionMonthlyBudgetUsd: 1e12 }],
    ['an hour below 0', { briefingHours: [-1] }],
    ['an hour above 23', { briefingHours: [24] }],
    ['an empty hour list', { briefingHours: [] }],
    ['an unknown time zone', { timeZone: 'Mars/Olympus_Mons' }],
    ['a briefing model not offered', { briefingModel: 'gpt-retired' }],
  ])('refuses %s with 400', async (_problem, change) => {
    const response = await Caller.owner().write({ ...chosen, ...change });

    expect(response.statusCode, response.body).toBe(400);
    expect((await Caller.owner().read()).json()).toMatchObject({
      overrides: noOverrides,
    });
    expect(published).toEqual([]);
  });
});
