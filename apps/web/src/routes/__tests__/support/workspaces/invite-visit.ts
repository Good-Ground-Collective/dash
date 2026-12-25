import {
  expect,
  type Locator,
  type Page,
  type Request,
} from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

export const inviteVisitPropsSchema = z.object({
  page: z.custom<Page>(),
  metadata: z
    .unknown()
    .transform((metadata) => projectSettingsSchema.parse(metadata)),
});

/** One person's browser on `/invite`, with a passkey authenticator that answers prompts by itself. */
export class InviteVisit {
  private readonly page: Page;
  private readonly missionControl: string;
  private readonly requests: Request[] = [];

  constructor(props: z.input<typeof inviteVisitPropsSchema>) {
    const valid = inviteVisitPropsSchema.parse(props);
    this.page = valid.page;
    this.missionControl = valid.metadata.missionControlUrl;
    this.page.on('request', (request) => this.requests.push(request));
  }

  /** Resets the stub, then returns a switch for whether the authenticator verifies the person. */
  async prepare(): Promise<(verified: boolean) => Promise<void>> {
    await this.page.request.post(
      `${this.missionControl}/api/auth/__stub/reset`,
    );

    const cdp = await this.page.context().newCDPSession(this.page);
    await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send(
      'WebAuthn.addVirtualAuthenticator',
      {
        options: {
          protocol: 'ctap2',
          transport: 'internal',
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      },
    );
    return async (isUserVerified) => {
      await cdp.send('WebAuthn.setUserVerified', {
        authenticatorId,
        isUserVerified,
      });
    };
  }

  async signInDirectly(): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/api/auth/__stub/sign-in`,
    );
  }

  /** Past the window in which Mission Control takes a sign-in as fresh. */
  async ageSession(): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/api/auth/__stub/age-session`,
    );
  }

  async scenario(name: string): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/api/workspaces/__stub/scenario?name=${name}`,
    );
  }

  async fillDetails(props: { name: string; email: string }): Promise<void> {
    await this.page.getByLabel('Display name').fill(props.name);
    await this.page.getByLabel('Email').fill(props.email);
  }

  async register(): Promise<void> {
    await this.page.getByRole('button', { name: 'Register passkey' }).click();
  }

  /** Saves the codes on the codes step, which every new account passes through. */
  async saveRecoveryCodes(): Promise<void> {
    await this.page.getByRole('checkbox').check();
    await this.page.getByRole('button', { name: 'Continue' }).click();
  }

  /** Clicks, answering the page load of `pathname` that follows with nothing, so the old document stays. */
  async clickAndStay(button: Locator, pathname: string): Promise<void> {
    await this.page.route(
      (url) => url.pathname === pathname,
      (route) => route.fulfill({ status: 204 }),
    );
    const held = this.page.waitForResponse((response) =>
      response.request().isNavigationRequest(),
    );
    await button.click();
    await held;
    await this.page.unrouteAll();
  }

  /** Sends the document `pageshow`, and says whether that started a navigation. */
  async showDocument(persisted: boolean): Promise<boolean> {
    return this.page.evaluate((persisted) => {
      let navigating = false;
      const note = () => {
        navigating = true;
      };
      window.navigation.addEventListener('navigate', note);
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted }));
      window.navigation.removeEventListener('navigate', note);
      return navigating;
    }, persisted);
  }

  /** Whether any request went to a path ending in `path`. */
  asked(path: string): boolean {
    return this.requests.some((request) =>
      new URL(request.url()).pathname.endsWith(path),
    );
  }

  async expectTitle(name: string): Promise<void> {
    await expect(
      this.page.getByRole('heading', { level: 1, name }),
    ).toBeVisible();
  }

  /** The token is nowhere the browser keeps things, and no request carried it except in a body sent to the API. */
  async expectForgotten(token: string): Promise<void> {
    await expect(this.page).toHaveURL(/\/invite$/u);
    const kept = await this.page.evaluate(() =>
      JSON.stringify([
        window.location.href,
        window.history.state,
        { ...window.sessionStorage },
        { ...window.localStorage },
        document.cookie,
      ]),
    );
    expect(kept).not.toContain(token);

    const carried = await Promise.all(
      this.requests.map(async (request) => ({
        url: request.url(),
        body: request.postData() ?? '',
        headers: JSON.stringify(await request.allHeaders()),
      })),
    );
    for (const { url, body, headers } of carried) {
      expect(url).not.toContain(token);
      expect(headers).not.toContain(token);
      if (body.includes(token)) {
        expect(url.startsWith(`${this.missionControl}/api/`)).toBe(true);
      }
    }
  }
}
