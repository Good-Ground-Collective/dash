import { HttpAgentProfiles } from '#lib/api/agent-profiles/agent-profiles.ts';
import { HttpClaudeTokens } from '#lib/api/claude-tokens/claude-tokens.ts';
import { HttpGithubConnect } from '#lib/api/github-connect/http-github-connect.ts';
import type { MissionStartReads } from '#lib/objectives/mission-start/mission-start-offers.ts';

/**
 * Reads what the Start mission sheet is filled from. A failed read is `null` and never fails the
 * page.
 */
export class MissionStartReader {
  static async read(props: {
    baseUrl: string;
    fetch: typeof fetch;
  }): Promise<MissionStartReads> {
    const [agents, tokens, connect] = await Promise.all([
      MissionStartReader.orNull('agents', () =>
        new HttpAgentProfiles(props).list(),
      ),
      MissionStartReader.orNull('Claude tokens', () =>
        new HttpClaudeTokens(props).listTokens(),
      ),
      MissionStartReader.orNull('GitHub account', () =>
        new HttpGithubConnect(props).status(),
      ),
    ]);
    return { agents, tokens, connect };
  }

  private static async orNull<T>(
    what: string,
    read: () => Promise<T>,
  ): Promise<T | null> {
    try {
      return await read();
    } catch (error) {
      console.warn(
        `Mission Control did not send the ${what} a mission starts with: ${String(error)}`,
      );
      return null;
    }
  }
}
