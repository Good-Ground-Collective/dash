import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PrincipalSession } from '#src/auth/services/identity/identity.ts';
import { FixedOwnerTimeZone } from '#src/spend/__tests__/support/fixed-owner-time-zone.ts';
import { ClassificationRig } from '#src/mentions/__tests__/support/classification/classification-rig.ts';
import { ada } from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import { filteredMentionsSchema } from '#src/mentions/contracts/filtered-mentions.ts';
import { MentionRoutes } from '#src/mentions/exposures/mention-routes/mention-routes.ts';
import { SpendMentionBudget } from '#src/mentions/services/mention-budget/mention-budget.ts';
import { fixedNow } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';

const graceId = '00000000-0000-4000-8000-0000000000a2';

class Served {
  readonly rig = new ClassificationRig();
  spentMicroUsd = 0;
  private app: ZodFastifyInstance | undefined;

  private readonly props: { configured: boolean };

  constructor(props: { configured: boolean }) {
    this.props = props;
  }

  async start(): Promise<ZodFastifyInstance> {
    const ownerTimeZone = new FixedOwnerTimeZone({ timeZone: 'UTC' });
    const routes = new MentionRoutes({
      review: this.rig.review,
      budget: this.props.configured
        ? new SpendMentionBudget({
            spend: { spentSince: async () => this.spentMicroUsd },
            ownerTimeZone,
            settings: { monthlyBudgetUsd: 0.001 },
            worstCaseMicroUsd: 100,
          })
        : null,
      ownerTimeZone,
      identity: {
        session: async ({ headers }): Promise<PrincipalSession | null> => {
          const userId = /session=(?<id>[\w-]+)/u.exec(
            headers.get('cookie') ?? '',
          )?.groups?.['id'];
          return userId === undefined
            ? null
            : {
                principalId: userId,
                kind: 'user',
                expiresAt: fixedNow,
                workspaceId: null,
              };
        },
      },
    });
    this.app ??= await new HttpServer({
      config: {
        corsOrigins: [BrowserOrigin.DASH_ORIGIN],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        BrowserOrigin.stamping(BrowserOrigin.DASH_ORIGIN),
        {
          plugin: async (app) => {
            routes.register(app);
          },
        },
      ],
    }).build();
    return this.app;
  }

  async get(url: string, userId: string = ada.userId) {
    return (await this.start()).inject({
      url,
      headers: { cookie: `session=${userId}` },
    });
  }

  async stop(): Promise<void> {
    await this.app?.close();
  }
}

const running: Served[] = [];

class Setups {
  static served(props: { configured: boolean } = { configured: true }): Served {
    const served = new Served(props);
    running.push(served);
    return served;
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(async () => {
  await Promise.all(running.splice(0).map(async (served) => served.stop()));
  vi.useRealTimers();
});

describe('mention routes', () => {
  it('needs a signed-in person', async () => {
    const app = await Setups.served().start();

    const reads = await Promise.all(
      ['/mentions/filtered', '/mentions/classification'].map(async (url) =>
        app.inject({ url }),
      ),
    );
    const override = await app.inject({
      method: 'PUT',
      url: '/mentions/00000000-0000-4000-8000-000000000001/override',
      payload: { decision: 'show' },
    });

    const dismissal = await app.inject({
      method: 'POST',
      url: '/mentions/dismiss',
      payload: { provider: 'github', externalId: 'IC_default' },
    });

    expect(reads.map(({ statusCode }) => statusCode)).toEqual([401, 401]);
    expect(override.statusCode).toBe(401);
    expect(dismissal.statusCode).toBe(401);
  });

  it('lists what was judged with each verdict, and the threshold a call is made at', async () => {
    const served = Setups.served();
    served.rig.classifier.answer({ actionable: 0.4, urgency: 2 });
    const mention = await served.rig.collect();
    await served.rig.classify(mention.id);

    const response = await served.get('/mentions/filtered');

    expect(response.statusCode).toBe(200);
    expect(filteredMentionsSchema.parse(response.json())).toMatchObject({
      threshold: 0.7,
      mentions: [
        {
          id: mention.id,
          shown: false,
          override: null,
          verdict: {
            outcome: 'classified',
            actionableProbability: 0.4,
            urgency: 2,
            model: 'gpt-6-luna',
          },
        },
      ],
    });
  });
});

describe('mention override route', () => {
  it('shows a hidden mention anyway on PUT, and the list remembers it', async () => {
    const served = Setups.served();
    served.rig.classifier.answer({ actionable: 0.4, urgency: 2 });
    const mention = await served.rig.collect();
    await served.rig.classify(mention.id);
    const app = await served.start();

    const put = await app.inject({
      method: 'PUT',
      url: `/mentions/${mention.id}/override`,
      headers: { cookie: `session=${ada.userId}` },
      payload: { decision: 'show' },
    });
    const listed = await served.get('/mentions/filtered');

    expect(put.statusCode).toBe(200);
    expect(put.json()).toMatchObject({ shown: true, override: 'show' });
    expect(listed.json()).toMatchObject({
      mentions: [{ id: mention.id, shown: true, override: 'show' }],
    });
    expect(served.rig.attention.open).toHaveLength(1);
  });
});

describe('mention dismiss route', () => {
  it('dismisses the mention behind a Needs you item on POST, hiding it for good', async () => {
    const served = Setups.served();
    served.rig.classifier.answer({ actionable: 0.9, urgency: 4 });
    const mention = await served.rig.collect();
    await served.rig.classify(mention.id);
    const app = await served.start();

    const post = await app.inject({
      method: 'POST',
      url: '/mentions/dismiss',
      headers: { cookie: `session=${ada.userId}` },
      payload: { provider: mention.provider, externalId: mention.externalId },
    });
    const listed = await served.get('/mentions/filtered');

    expect(post.statusCode).toBe(200);
    expect(post.json()).toMatchObject({
      id: mention.id,
      shown: false,
      override: 'hide',
    });
    expect(listed.json()).toMatchObject({
      mentions: [{ id: mention.id, shown: false, override: 'hide' }],
    });
    expect(served.rig.attention.open).toEqual([]);
  });

  it('answers 404 when dismissing a mention the person does not hold', async () => {
    const served = Setups.served();
    served.rig.classifier.answer({ actionable: 0.9, urgency: 4 });
    const mention = await served.rig.collect();
    await served.rig.classify(mention.id);

    const response = await (
      await served.start()
    ).inject({
      method: 'POST',
      url: '/mentions/dismiss',
      headers: { cookie: `session=${graceId}` },
      payload: { provider: mention.provider, externalId: mention.externalId },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'MENTION_NOT_FOUND' });
  });
});

describe('mention override route for another person', () => {
  it('answers 404 for a mention that is not the person’s own', async () => {
    const served = Setups.served();
    served.rig.classifier.answer({ actionable: 0.4, urgency: 2 });
    const mention = await served.rig.collect();
    await served.rig.classify(mention.id);

    const response = await (
      await served.start()
    ).inject({
      method: 'PUT',
      url: `/mentions/${mention.id}/override`,
      headers: { cookie: `session=${graceId}` },
      payload: { decision: 'hide' },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'MENTION_NOT_FOUND' });
  });

  it('lists only the signed-in person’s mentions', async () => {
    const served = Setups.served();
    served.rig.classifier.answer({ actionable: 0.4, urgency: 2 });
    const mention = await served.rig.collect();
    await served.rig.classify(mention.id);

    const response = await served.get('/mentions/filtered', graceId);

    expect(response.json()).toMatchObject({ mentions: [] });
  });
});

describe('mention classification report', () => {
  it('shows the month’s spend against the cap while judging runs', async () => {
    const served = Setups.served();
    served.spentMicroUsd = 300;

    const response = await served.get('/mentions/classification');

    expect(response.json()).toEqual({
      configured: true,
      budget: {
        month: '2026-11',
        spentUsd: 0.0003,
        capUsd: 0.001,
        reached: false,
      },
      stoppedBecause: null,
    });
  });

  it('says the monthly budget is used up when what is left no longer covers a call', async () => {
    const served = Setups.served();
    served.spentMicroUsd = 950;

    const response = await served.get('/mentions/classification');

    expect(response.json()).toMatchObject({
      budget: { reached: true },
      stoppedBecause: 'monthly_budget_used',
    });
  });

  it('says there is no key to judge with when none is set', async () => {
    const served = Setups.served({ configured: false });

    const response = await served.get('/mentions/classification');

    expect(response.json()).toMatchObject({
      configured: false,
      budget: { capUsd: 0, reached: false },
      stoppedBecause: 'not_configured',
    });
  });
});
