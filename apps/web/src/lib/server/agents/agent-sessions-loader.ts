import { redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { AgentSession } from '#lib/agents/agent-session-contracts.ts';
import { HttpAgentSessions } from '#lib/agents/http-agent-sessions.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { ReturnTo } from '#lib/auth/return-to.ts';
import {
  type AddressedPageLoadEvent,
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';

export const agentSessionsLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type AgentSessionsLoaderProps = z.input<
  typeof agentSessionsLoaderPropsSchema
>;

export type AgentSessionsState =
  | { status: 'loaded'; sessions: AgentSession[] }
  | { status: 'no-active-workspace' }
  | { status: 'failed' };

export interface AgentsPageData {
  agents: AgentSessionsState;
}

/** Reads the sessions for the Agents page. A failed read never fails the page. */
export interface AgentSessionsLoader {
  /** `/agents`, for a signed-in person. */
  readonly page: (event: AddressedPageLoadEvent) => Promise<AgentsPageData>;
  /** The sessions for a page that already knows the person is signed in, such as Home. */
  readonly read: (event: AuthPageLoadEvent) => Promise<AgentSessionsState>;
}

export class MissionControlAgentSessionsLoader implements AgentSessionsLoader {
  private readonly apiBaseUrl: string;

  constructor(props: AgentSessionsLoaderProps) {
    this.apiBaseUrl = agentSessionsLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly page = async (
    event: AddressedPageLoadEvent,
  ): Promise<AgentsPageData> => {
    const shell = shellDataSchema.parse(await event.parent());
    if (shell.viewer === null) {
      redirect(
        303,
        ReturnTo.signInFor(`${event.url.pathname}${event.url.search}`),
      );
    }
    return { agents: await this.read(event) };
  };

  readonly read = async (
    event: AuthPageLoadEvent,
  ): Promise<AgentSessionsState> => {
    const reads = new HttpAgentSessions({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
    try {
      return { status: 'loaded', sessions: await reads.list() };
    } catch (error) {
      if (
        error instanceof MissionControlError &&
        error.code === 'NO_ACTIVE_WORKSPACE'
      ) {
        return { status: 'no-active-workspace' };
      }
      console.warn(
        `Mission Control did not list agent sessions: ${String(error)}`,
      );
      return { status: 'failed' };
    }
  };
}
