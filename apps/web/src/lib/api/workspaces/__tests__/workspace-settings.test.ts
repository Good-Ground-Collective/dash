import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpWorkspaceSettings } from '#lib/api/workspaces/workspace-settings.ts';

const values = {
  briefingMonthlyBudgetUsd: 10,
  summaryMonthlyBudgetUsd: 5,
  mentionMonthlyBudgetUsd: 5,
  reviewPickMonthlyBudgetUsd: 2,
  briefingModel: 'gpt-default',
  briefingHours: [7, 9],
  timeZone: 'America/New_York',
};
const overrides = {
  briefingMonthlyBudgetUsd: null,
  summaryMonthlyBudgetUsd: 3,
  mentionMonthlyBudgetUsd: null,
  reviewPickMonthlyBudgetUsd: null,
  briefingModel: null,
  briefingHours: null,
  timeZone: null,
};
const view = {
  defaults: values,
  overrides,
  effective: values,
  allowedBriefingModels: ['gpt-default'],
};

const recordingFetchPropsSchema = z.object({
  response: z.custom<() => Response>((value) => value instanceof Function),
});

class RecordingFetch {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];
  private readonly response: () => Response;

  constructor(props: z.input<typeof recordingFetchPropsSchema>) {
    const { response } = recordingFetchPropsSchema.parse(props);
    this.response = response;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    this.calls.push({ url: String(input), init });
    return this.response();
  };

  client(): HttpWorkspaceSettings {
    return new HttpWorkspaceSettings({
      baseUrl: 'https://api.example.test/mc',
      fetch: this.fetch,
    });
  }
}

describe('HttpWorkspaceSettings', () => {
  it('reads GET /api/workspaces/settings with credentials', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json(view),
    });

    await expect(recording.client().read()).resolves.toEqual(view);

    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/api/workspaces/settings',
    );
    expect(recording.calls[0]?.init?.method).toBe('GET');
    expect(recording.calls[0]?.init?.credentials).toBe('include');
  });

  it('puts every override and answers the fresh view', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json(view),
    });

    await expect(recording.client().save(overrides)).resolves.toEqual(view);

    expect(recording.calls[0]?.init?.method).toBe('PUT');
    expect(recording.calls[0]?.init?.body).toBe(JSON.stringify(overrides));
  });

  it('rejects with Mission Control’s refusal', async () => {
    const recording = new RecordingFetch({
      response: () =>
        Response.json(
          { code: 'WORKSPACE_PERMISSION_DENIED', message: 'Not allowed.' },
          { status: 403 },
        ),
    });

    const refusal = recording.client().save(overrides);

    await expect(refusal).rejects.toBeInstanceOf(MissionControlError);
    await expect(refusal).rejects.toMatchObject({
      code: 'WORKSPACE_PERMISSION_DENIED',
      serverMessage: 'Not allowed.',
    });
  });
});
