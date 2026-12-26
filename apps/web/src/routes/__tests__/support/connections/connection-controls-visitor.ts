import type { Page } from '@playwright/test';
import { z } from 'zod';

export const connectionControlsVisitorPropsSchema = z.object({
  missionControl: z.url(),
});

/** Signs a person in and opens pages as an owner or a member, to see their connection controls. */
export class ConnectionControlsVisitor {
  private readonly missionControl: string;

  constructor(props: z.input<typeof connectionControlsVisitorPropsSchema>) {
    this.missionControl =
      connectionControlsVisitorPropsSchema.parse(props).missionControl;
  }

  async post(page: Page, path: string): Promise<void> {
    await page.request.post(`${this.missionControl}${path}`);
  }

  async signIn(
    page: Page,
    props: { github: 'linked' | 'authorize' },
  ): Promise<void> {
    await this.post(page, '/api/auth/__stub/reset');
    await this.post(page, '/api/auth/__stub/sign-in');
    await this.post(
      page,
      `/integrations/github/__stub/scenario?name=${props.github}`,
    );
    await this.post(page, '/integrations/github/__stub/feed?name=populated');
  }

  /** Acts as `owner` or `member` in the one workspace, then opens `path` hydrated. */
  async open(
    page: Page,
    role: 'owner' | 'member',
    path: string,
  ): Promise<void> {
    await this.post(
      page,
      `/api/workspaces/__stub/scenario?name=${role === 'owner' ? 'one-workspace' : 'member'}`,
    );
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }
}
