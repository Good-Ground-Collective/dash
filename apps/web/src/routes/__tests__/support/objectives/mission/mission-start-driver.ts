import { expect, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';
import { missionThreadId } from './objectives-mission-start-stub.ts';

const receivedSchema = z.object({
  asked: z.array(z.record(z.string(), z.string())),
  started: z.array(z.record(z.string(), z.unknown())),
});

const missionStartDriverPropsSchema = z.object({
  page: z.custom<Page>((value) => value instanceof Object),
  missionControl: z.url(),
});

/** The Start mission sheet on an Objective page, and the stubs behind it. */
export class MissionStartDriver {
  private readonly page: Page;
  private readonly missionControl: string;

  constructor(props: z.input<typeof missionStartDriverPropsSchema>) {
    const parsed = missionStartDriverPropsSchema.parse(props);
    this.page = parsed.page;
    this.missionControl = parsed.missionControl;
  }

  /** Goodie with a pinned token and a bench with room for three tickets. */
  async seed(): Promise<void> {
    await this.post(
      `/api/agent-profiles/__stub/mission-agents?benchId=${MissionStartDriver.BENCH_ID}`,
    );
    await this.post(
      `/api/claude-tokens/__stub/scenario?name=readings&agentProfileId=${MissionStartDriver.GOODIE_ID}&pinned=bb80`,
    );
    const saved = await this.page.request.put(
      `${this.missionControl}/api/tasks/settings`,
      {
        data: {
          defaultBenchId: MissionStartDriver.BENCH_ID,
          benches: [
            {
              benchId: MissionStartDriver.BENCH_ID,
              taskTimeLimitMinutes: 30,
              chatSilenceLimitMinutes: 60,
              chatIdleTimeoutMinutes: 15,
              maxSlots: 8,
            },
          ],
        },
      },
    );
    expect(saved.status()).toBe(200);
  }

  async readiness(
    name: 'ready' | 'warning' | 'failing' | 'host' | 'host-blocked',
    marked?: string,
  ): Promise<void> {
    const query = new URLSearchParams(
      marked === undefined ? { name } : { name, marked },
    );
    await this.post(`/objectives/__stub/readiness?${query.toString()}`);
  }

  async answerStart(
    name: 'ok' | 'running' | 'refused' | 'needs-mac',
  ): Promise<void> {
    await this.post(`/objectives/__stub/mission-start?name=${name}`);
  }

  /** Puts a mission chat on `objectiveId`, the passkeys epic when left out. */
  async chat(
    state: 'none' | 'running' | 'ended',
    objectiveId?: string,
    network?: 'local',
  ): Promise<void> {
    const query = new URLSearchParams({ state });
    if (objectiveId !== undefined) query.set('on', objectiveId);
    if (network !== undefined) query.set('network', network);
    await this.post(`/objectives/__stub/mission-chat?${query.toString()}`);
  }

  /** Asks the stub's mission over `objectiveId` to stop and has the stop delivered. */
  async stopMission(objectiveId: string): Promise<void> {
    await this.post(`/objectives/${objectiveId}/mission/stop`);
    await this.post('/objectives/__stub/mission-stop-delivered');
  }

  async received(): Promise<z.infer<typeof receivedSchema>> {
    const response = await this.page.request.get(
      `${this.missionControl}/objectives/__stub/mission-starts`,
    );
    return receivedSchema.parse(await response.json());
  }

  trigger(): Locator {
    return this.page
      .locator('[data-part="objective-actions"]')
      .getByRole('button', { name: 'Start mission' });
  }

  sheet(): Locator {
    return this.page.getByRole('dialog');
  }

  hostRow(): Locator {
    return this.sheet().locator('[data-check="host"]');
  }

  hostSwitch(): Locator {
    return this.sheet().getByRole('switch', {
      name: 'Run on Mac, outside a container',
    });
  }

  localNetworkSwitch(): Locator {
    return this.sheet().getByRole('switch', { name: 'Local network' });
  }

  /** Submits, and answers the `hostConfirmed` field the browser posted, `null` when it posted none. */
  async postedHostConfirmation(): Promise<string | null> {
    const request = this.page.waitForRequest(
      (sent) => sent.method() === 'POST',
    );
    await this.submit().click();
    return new URLSearchParams((await request).postData() ?? '').get(
      'hostConfirmed',
    );
  }

  submit(): Locator {
    return this.sheet().getByRole('button', { name: 'Start mission' });
  }

  async open(path: string): Promise<Locator> {
    await this.page.goto(path);
    await this.trigger().click();
    await expect(this.sheet()).toBeVisible();
    return this.sheet();
  }

  private async post(path: string): Promise<void> {
    const response = await this.page.request.post(
      `${this.missionControl}${path}`,
    );
    expect(response.ok(), `POST ${path} answered ${response.status()}`).toBe(
      true,
    );
  }

  static readonly GOODIE_ID = 'a0000000-0000-4000-8000-000000000001';
  static readonly BENCH_ID = '30000000-0000-4000-8000-000000000001';
  static readonly THREAD_ID = missionThreadId;
}
