import { z } from 'zod';
import {
  agentNameListSchema,
  type AgentTokenLoan,
  agentTokenLoansSchema,
  type ClaudeToken,
  claudeTokenListSchema,
  claudeTokenSchema,
  type ListedClaudeToken,
} from '#lib/api/claude-tokens/claude-token-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpClaudeTokensPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z.number().int().positive().default(5000),
});

export type HttpClaudeTokensProps = z.input<typeof httpClaudeTokensPropsSchema>;

/**
 * The signed-in person's Claude tokens. A token's value only ever travels to Mission Control.
 * Failures are `MissionControlError`s: code `SIGN_IN_REQUIRED` when signed out,
 * `CLAUDE_TOKENS_UNAVAILABLE` (503) when the server can't keep tokens.
 */
export interface ClaudeTokens {
  /**
   * Oldest first, each with the names of the agents it is lent to, archived agents included. The
   * names are `null`, which says nothing about lending, when Mission Control can't list the agents.
   */
  list(): Promise<ListedClaudeToken[]>;
  /** Oldest first, without asking which agents they are lent to by name. */
  listTokens(): Promise<ClaudeToken[]>;
  /** Replaces the tokens the signed-in person lends the agent, leaving other people's loans. */
  replaceLoans(props: {
    agentProfileId: string;
    loans: AgentTokenLoan[];
  }): Promise<void>;
  add(props: { label: string; token: string }): Promise<ClaudeToken>;
  rename(props: { id: string; label: string }): Promise<ClaudeToken>;
  /** Gives the token a new value, which clears its broken state. */
  replaceValue(props: { id: string; token: string }): Promise<ClaudeToken>;
  remove(props: { id: string }): Promise<void>;
}

/** Calls Mission Control's `/api/claude-tokens` routes with credentials. */
export class HttpClaudeTokens implements ClaudeTokens {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpClaudeTokensProps) {
    const valid = httpClaudeTokensPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async list(): Promise<ListedClaudeToken[]> {
    const [tokens, names] = await Promise.all([
      this.listTokens(),
      this.agentNames(),
    ]);
    return tokens.map((token) => ({
      ...token,
      agentNames:
        names &&
        token.lentTo.flatMap(
          ({ agentProfileId }) => names.get(agentProfileId) ?? [],
        ),
    }));
  }

  async listTokens(): Promise<ClaudeToken[]> {
    const { tokens } = await this.read({
      path: 'api/claude-tokens',
      schema: claudeTokenListSchema,
    });
    return tokens;
  }

  async replaceLoans(props: {
    agentProfileId: string;
    loans: AgentTokenLoan[];
  }): Promise<void> {
    const path = `api/agent-profiles/${encodeURIComponent(props.agentProfileId)}/claude-tokens`;
    const response = await this.send({
      method: 'PUT',
      path,
      body: { tokens: props.loans },
    });
    await this.endpoint.read({
      path,
      response,
      schema: agentTokenLoansSchema,
    });
  }

  async add(props: { label: string; token: string }): Promise<ClaudeToken> {
    return this.write({
      method: 'POST',
      path: 'api/claude-tokens',
      body: { label: props.label, token: props.token },
    });
  }

  async rename(props: { id: string; label: string }): Promise<ClaudeToken> {
    return this.write({
      method: 'PATCH',
      path: HttpClaudeTokens.tokenPath(props.id),
      body: { label: props.label },
    });
  }

  async replaceValue(props: {
    id: string;
    token: string;
  }): Promise<ClaudeToken> {
    return this.write({
      method: 'PUT',
      path: `${HttpClaudeTokens.tokenPath(props.id)}/value`,
      body: { token: props.token },
    });
  }

  async remove(props: { id: string }): Promise<void> {
    const path = HttpClaudeTokens.tokenPath(props.id);
    const response = await this.send({ method: 'DELETE', path });
    await this.endpoint.readNoContent({ path, response });
  }

  private async agentNames(): Promise<Map<string, string> | null> {
    try {
      const { profiles } = await this.read({
        path: 'api/agent-profiles?archived=true',
        schema: agentNameListSchema,
      });
      return new Map(profiles.map(({ id, name }) => [id, name]));
    } catch (error) {
      console.warn(`Mission Control did not list agents: ${String(error)}`);
      return null;
    }
  }

  private async read<T>(props: {
    path: string;
    schema: z.ZodType<T>;
  }): Promise<T> {
    const response = await this.send({ method: 'GET', path: props.path });
    return this.endpoint.read({ ...props, response });
  }

  private async write(props: {
    method: 'POST' | 'PATCH' | 'PUT';
    path: string;
    body: object;
  }): Promise<ClaudeToken> {
    const response = await this.send(props);
    return this.endpoint.read({
      path: props.path,
      response,
      schema: claudeTokenSchema,
    });
  }

  private async send(props: {
    method: string;
    path: string;
    body?: object;
  }): Promise<Response> {
    const carried =
      props.body === undefined
        ? { headers: { accept: 'application/json' } }
        : {
            headers: {
              accept: 'application/json',
              'content-type': 'application/json',
            },
            body: JSON.stringify(props.body),
          };
    return this.fetcher(this.endpoint.url(props.path), {
      method: props.method,
      credentials: 'include',
      signal: AbortSignal.timeout(this.timeoutMs),
      ...carried,
    });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpClaudeTokens {
    return new HttpClaudeTokens({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }

  private static tokenPath(id: string): string {
    return `api/claude-tokens/${encodeURIComponent(id)}`;
  }
}
