import { z } from 'zod';
import type { JiraSiteList } from '#lib/api/jira-sites/jira-site-contracts.ts';
import type { JiraSiteChanges } from '#lib/api/jira-sites/jira-sites.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

/**
 * What reading, adding or removing a site gave. `sites` carries every site to show now, and
 * `added` names the one just added. `problem` is a message to show beside the form, and
 * `aboutInput` says whether it faults the values entered, so the form marks its fields invalid.
 * `signed-out` means the session is gone.
 */
export type JiraSiteOutcome =
  | { kind: 'sites'; sites: JiraSiteList['sites']; added: string | null }
  | { kind: 'problem'; message: string; aboutInput: boolean }
  | { kind: 'signed-out' };

export const jiraSiteFlowPropsSchema = z.object({
  sites: z.custom<JiraSiteChanges>(),
});

export type JiraSiteFlowProps = z.input<typeof jiraSiteFlowPropsSchema>;

const refusalCodes = new Set([
  'JIRA_SITE_REFUSED',
  'JIRA_SITE_UNAVAILABLE',
  'JIRA_SITE_RATE_LIMITED',
]);

/** The person's Jira sites: Settings adds and removes them, and the Objectives page reads them to offer what to follow. */
export class JiraSiteFlow {
  private readonly sites: JiraSiteChanges;

  constructor(props: JiraSiteFlowProps) {
    this.sites = jiraSiteFlowPropsSchema.parse(props).sites;
  }

  async load(): Promise<JiraSiteOutcome> {
    return this.attempt({
      failure: 'Dash couldn’t list your Jira sites. Reload to try again.',
      run: async () => ({ ...(await this.sites.list()), added: null }),
    });
  }

  /** Mission Control checks the credentials with Atlassian first, so a refusal arrives as a message that says what is wrong. */
  async add(props: {
    site: string;
    email: string;
    token: string;
  }): Promise<JiraSiteOutcome> {
    const site = props.site.trim();
    const email = props.email.trim();
    const token = props.token.trim();
    if (site.length === 0 || email.length === 0 || token.length === 0) {
      return {
        kind: 'problem',
        message: 'Fill in the site, your Atlassian email and the API token.',
        aboutInput: true,
      };
    }
    return this.attempt({
      failure: 'Dash couldn’t add that site. Try again.',
      run: async () => {
        const added = await this.sites.add({ site, email, token });
        return { ...(await this.sites.list()), added: added.site };
      },
    });
  }

  async remove(props: { id: string }): Promise<JiraSiteOutcome> {
    return this.attempt({
      failure: 'Dash couldn’t remove that site. Try again.',
      run: async () => ({ ...(await this.sites.remove(props)), added: null }),
    });
  }

  private async attempt(props: {
    failure: string;
    run: () => Promise<JiraSiteList & { added: string | null }>;
  }): Promise<JiraSiteOutcome> {
    try {
      const { sites, added } = await props.run();
      return { kind: 'sites', sites, added };
    } catch (cause) {
      if (cause instanceof MissionControlError && cause.status === 401) {
        return { kind: 'signed-out' };
      }
      const shown =
        cause instanceof MissionControlError && refusalCodes.has(cause.code);
      return {
        kind: 'problem',
        message: shown ? cause.message : props.failure,
        aboutInput: shown && cause.code === 'JIRA_SITE_REFUSED',
      };
    }
  }
}
