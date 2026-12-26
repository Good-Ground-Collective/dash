import type { Locator, Page } from '@playwright/test';
import { z } from 'zod';

const receivedSchema = z.object({ received: z.array(z.string()) });

/** The page of the epic the stub's mission runs over. */
export const missionEpicPath = '/objectives/E_passkeys?tab=mission';

/** The Mission panel on an epic's Objective page, and the stub's mission behind it, as the person sees and sets them. */
export class MissionPageDriver {
  private readonly page: Page;
  private readonly missionControl: string;

  constructor(props: { page: Page; missionControl: string }) {
    this.page = props.page;
    this.missionControl = props.missionControl;
  }

  panel(): Locator {
    return this.page.locator('[data-part="objective-mission"]');
  }

  /** The column beside the chat: progress, waves and the run's facts. */
  sidebar(): Locator {
    return this.page.locator('[data-part="mission-sidebar"]');
  }

  /** The Answer of a waiting decision in the sidebar. */
  decisionAnswer(): Locator {
    return this.sidebar().getByRole('button', { name: 'Answer' });
  }

  /** The sidebar's list of waves. */
  waves(): Locator {
    return this.sidebar().getByRole('list', { name: 'Waves' });
  }

  /** The line above the chat saying who runs the mission and what they are doing. */
  strip(): Locator {
    return this.page.locator('[data-part="mission-strip"]');
  }

  /** The sidebar's facts about the mission chat's run. */
  runFacts(): Locator {
    return this.page.locator('[data-part="mission-run-facts"]');
  }

  /** The mission controls in the page header. */
  headerControls(): Locator {
    return this.page.locator('[data-part="objective-actions"]');
  }

  region(): Locator {
    return this.page.getByRole('region', { name: 'Mission', exact: true });
  }

  async setMission(name: string): Promise<void> {
    await this.post(`/objectives/__stub/mission?name=${name}`);
  }

  async announceUpdate(): Promise<void> {
    await this.post('/objectives/__stub/mission-updated');
  }

  async deliverStop(): Promise<void> {
    await this.post('/objectives/__stub/mission-stop-delivered');
  }

  /** The Stop of the mission that reports over the objective, apart from the chat row's. */
  reportedStop(): Locator {
    return this.page.locator('[data-part="mission-stop"] summary');
  }

  chatRow(): Locator {
    return this.page.locator('[data-part="mission-chat"]');
  }

  async setChat(state: string, on = 'E_passkeys'): Promise<void> {
    await this.post(`/objectives/__stub/mission-chat?state=${state}&on=${on}`);
  }

  async controlsReceived(): Promise<string[]> {
    const response = await this.page.request.get(
      `${this.missionControl}/objectives/__stub/mission-controls`,
    );
    return receivedSchema.parse(await response.json()).received;
  }

  async setQuestions(name: string): Promise<void> {
    await this.post(`/api/needs-you/__stub/scenario?name=${name}`);
  }

  async horizontalOverflow(): Promise<number> {
    return this.page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }

  private async post(path: string): Promise<void> {
    await this.page.request.post(`${this.missionControl}${path}`);
  }
}
