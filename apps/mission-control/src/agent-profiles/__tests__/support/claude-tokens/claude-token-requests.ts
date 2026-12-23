import { z } from 'zod';

import type { AgentProfilesHarness } from '#src/agent-profiles/__tests__/support/agent-profiles-harness.ts';
import { fakeClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/claude-token-fixtures.ts';
import {
  claudeTokenListSchema,
  claudeTokenViewSchema,
} from '#src/agent-profiles/contracts/claude-tokens.ts';

const claudeTokenRequestsPropsSchema = z.object({
  harness: z.custom<AgentProfilesHarness>(),
});

export const claudeTokensUrl = '/api/claude-tokens';

/** What the tests ask the Claude token and loan routes, as the owner unless a `cookie` says otherwise. */
export class ClaudeTokenRequests {
  private readonly harness: AgentProfilesHarness;

  constructor(props: z.input<typeof claudeTokenRequestsPropsSchema>) {
    this.harness = claudeTokenRequestsPropsSchema.parse(props).harness;
  }

  add(props: { token?: string; cookie?: string | undefined } = {}) {
    return this.harness.request({
      method: 'POST',
      url: claudeTokensUrl,
      payload: {
        label: ' Laptop ',
        token: props.token ?? fakeClaudeTokens.first,
      },
      cookie: props.cookie,
    });
  }

  async addedId(cookie?: string): Promise<string> {
    return claudeTokenViewSchema.parse((await this.add({ cookie })).body).id;
  }

  async listed(cookie?: string) {
    const answer = await this.harness.request({
      method: 'GET',
      url: claudeTokensUrl,
      cookie,
    });
    return claudeTokenListSchema.parse(answer.body).tokens;
  }

  lend(props: {
    agentProfileId: string;
    tokens: { claudeTokenId: string; pinned: boolean }[];
    cookie?: string;
  }) {
    return this.harness.request({
      method: 'PUT',
      url: `/api/agent-profiles/${props.agentProfileId}/claude-tokens`,
      payload: { tokens: props.tokens },
      cookie: props.cookie,
    });
  }

  /** One request for each way of changing the token `id`. */
  static writesTo(id: string) {
    const url = `${claudeTokensUrl}/${id}`;
    return [
      { method: 'PATCH', url, payload: { label: 'Desk' } },
      {
        method: 'PUT',
        url: `${url}/value`,
        payload: { token: fakeClaudeTokens.second },
      },
      { method: 'DELETE', url },
    ] as const;
  }
}
