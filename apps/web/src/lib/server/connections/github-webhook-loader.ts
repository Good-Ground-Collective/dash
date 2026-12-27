import { z } from 'zod';
import { HttpGithubWebhook } from '#lib/api/github-webhook/github-webhook.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import type { GithubWebhookState } from '#lib/connections/webhooks/github-webhook-state.ts';
import type { AuthPageLoadEvent } from '#lib/server/auth-page-loader.ts';

export const githubWebhookLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type GithubWebhookLoaderProps = z.input<
  typeof githubWebhookLoaderPropsSchema
>;

/**
 * Reads the GitHub App's webhook for the page that shows it. A failed read never fails the page.
 */
export interface GithubWebhookLoader {
  readonly read: (event: AuthPageLoadEvent) => Promise<GithubWebhookState>;
}

export class MissionControlGithubWebhookLoader implements GithubWebhookLoader {
  private readonly apiBaseUrl: string;

  constructor(props: GithubWebhookLoaderProps) {
    this.apiBaseUrl = githubWebhookLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly read = async (
    event: AuthPageLoadEvent,
  ): Promise<GithubWebhookState> => {
    const reads = new HttpGithubWebhook({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
    try {
      return { status: 'loaded', webhook: await reads.get() };
    } catch (error) {
      console.warn(
        `Mission Control did not send the GitHub webhook: ${String(error)}`,
      );
      return { status: 'failed' };
    }
  };
}
