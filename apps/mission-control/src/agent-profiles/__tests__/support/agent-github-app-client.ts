import { z } from 'zod';

import { AgentProfilesHarness } from '#src/agent-profiles/__tests__/support/agent-profiles-harness.ts';
import { StubGithubAppMinting } from '#src/agent-profiles/__tests__/support/stub-github-app-minting.ts';
import { agentProfileViewSchema } from '#src/agent-profiles/contracts/agent-profiles.ts';

const privateKey = StubGithubAppMinting.privateKey();

export const agentGithubApp = {
  appId: '1234',
  slug: 'acme-agent',
  installationId: '42',
  privateKey,
};

/** A line of the key's base64, which no response may carry. */
export const agentGithubAppKeyLine = privateKey.split('\n')[1] ?? '';

const agentGithubAppClientPropsSchema = z.object({
  harness: z.custom<AgentProfilesHarness>(),
  id: z.uuid(),
});

/** The signed-in owner connecting a GitHub App to one of their profiles over HTTP. */
export class AgentGithubAppClient {
  readonly harness: AgentProfilesHarness;
  readonly id: string;
  readonly url: string;

  constructor(props: z.input<typeof agentGithubAppClientPropsSchema>) {
    const parsed = agentGithubAppClientPropsSchema.parse(props);
    this.harness = parsed.harness;
    this.id = parsed.id;
    this.url = `/api/agent-profiles/${parsed.id}/github-app`;
  }

  async connect(
    changes: Partial<typeof agentGithubApp> = {},
  ): Promise<{ statusCode: number; body: unknown }> {
    return this.harness.request({
      method: 'PUT',
      url: this.url,
      payload: { ...agentGithubApp, ...changes },
    });
  }

  async read(): Promise<{ statusCode: number; body: unknown }> {
    return this.harness.request({
      method: 'GET',
      url: `/api/agent-profiles/${this.id}`,
    });
  }

  async githubApp() {
    return agentProfileViewSchema.parse((await this.read()).body).githubApp;
  }

  static async start(
    props: { identities?: boolean } = {},
  ): Promise<AgentGithubAppClient> {
    const harness = await AgentProfilesHarness.start(props);
    return new AgentGithubAppClient({
      harness,
      id: await harness.createdId('Reviewer'),
    });
  }
}
