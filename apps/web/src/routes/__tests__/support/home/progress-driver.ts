import type { Page } from '@playwright/test';

/** Puts the stub's person into the state a Home item checks. */
export class ProgressDriver {
  private readonly page: Page;
  private readonly missionControl: string;

  constructor(props: { page: Page; missionControl: string }) {
    this.page = props.page;
    this.missionControl = props.missionControl;
  }

  async connectGitHub(): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/integrations/github/__stub/scenario?name=linked`,
    );
  }

  /** The GitHub feed Needs you and Since yesterday read from. */
  async feed(scenario: string): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/integrations/github/__stub/feed?name=${scenario}`,
    );
  }

  /** `empty` before the first initiative, `populated` after. */
  async objectives(scenario: string): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/objectives/__stub/scenario?name=${scenario}`,
    );
  }

  /** Registers a passkey through the stub, which trusts any credential. */
  async addPasskey(id: string): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/api/auth/passkey/verify-registration`,
      { data: { response: { id }, name: id } },
    );
  }
}
