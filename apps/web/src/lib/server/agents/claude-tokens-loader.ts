import { redirect } from '@sveltejs/kit';
import { z } from 'zod';
import {
  claudeTokensUnavailableCode,
  type ListedClaudeToken,
} from '#lib/api/claude-tokens/claude-token-contracts.ts';
import { HttpClaudeTokens } from '#lib/api/claude-tokens/claude-tokens.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import {
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';

export const claudeTokensLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type ClaudeTokensLoaderProps = z.input<
  typeof claudeTokensLoaderPropsSchema
>;

export type ClaudeTokensState =
  | { status: 'loaded'; tokens: ListedClaudeToken[] }
  | { status: 'unavailable' }
  | { status: 'failed' };

export interface ClaudeTokensPageData {
  claudeTokens: ClaudeTokensState;
}

/** Reads the person's Claude tokens for Settings. A failed read never fails the page. */
export interface ClaudeTokensLoader {
  /** `/settings/claude-tokens`, for a signed-in person. */
  readonly page: (event: AuthPageLoadEvent) => Promise<ClaudeTokensPageData>;
}

export class MissionControlClaudeTokensLoader implements ClaudeTokensLoader {
  private readonly apiBaseUrl: string;

  constructor(props: ClaudeTokensLoaderProps) {
    this.apiBaseUrl = claudeTokensLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly page = async (
    event: AuthPageLoadEvent,
  ): Promise<ClaudeTokensPageData> => {
    const shell = shellDataSchema.parse(await event.parent());
    if (shell.viewer === null) redirect(303, '/sign-in');
    return { claudeTokens: await this.read(event) };
  };

  private async read(event: AuthPageLoadEvent): Promise<ClaudeTokensState> {
    const claudeTokens = new HttpClaudeTokens({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
    try {
      return { status: 'loaded', tokens: await claudeTokens.list() };
    } catch (error) {
      if (
        error instanceof MissionControlError &&
        error.code === claudeTokensUnavailableCode
      ) {
        return { status: 'unavailable' };
      }
      console.warn(
        `Mission Control did not list Claude tokens: ${String(error)}`,
      );
      return { status: 'failed' };
    }
  }
}
