import type { GithubWebhook } from '#lib/api/github-webhook/github-webhook.ts';

/** The GitHub App's webhook as Settings › GitHub was given it. */
export type GithubWebhookState =
  { status: 'loaded'; webhook: GithubWebhook } | { status: 'failed' };
