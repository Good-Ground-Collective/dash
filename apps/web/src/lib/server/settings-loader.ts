import { redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { DeviceToken } from '#lib/api/device-registry/device-token-contracts.ts';
import {
  missionControlBaseUrlSchema,
  type Passkey,
  type Viewer,
} from '#lib/api/mission-control.ts';
import type { BenchSettingsState } from '#lib/benches/bench-settings-view.ts';
import type { BriefingState } from '#lib/briefing/briefing-view.ts';
import type { GithubWebhookState } from '#lib/connections/webhooks/github-webhook-state.ts';
import type { GithubFeedState } from '#lib/github-feed/feed-view.ts';
import {
  type AuthPageLoader,
  type AuthPageLoadEvent,
  MissionControlAuthPageLoader,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';
import {
  type BenchSettingsLoader,
  MissionControlBenchSettingsLoader,
} from '#lib/server/benches/bench-settings-loader.ts';
import {
  type GithubWebhookLoader,
  MissionControlGithubWebhookLoader,
} from '#lib/server/connections/github-webhook-loader.ts';
import {
  type BriefingLoader,
  MissionControlBriefingLoader,
} from '#lib/server/briefing/briefing-loader.ts';
import {
  type GithubFeedLoader,
  MissionControlGithubFeedLoader,
} from '#lib/server/github-feed-loader.ts';
import {
  MissionControlTaskSettingsLoader,
  type TaskSettingsLoader,
} from '#lib/server/tasks/task-settings-loader.ts';
import {
  MissionControlWatchedChecksLoader,
  type WatchedChecksLoader,
} from '#lib/server/watched-checks/watched-checks-loader.ts';
import { SettingsSections } from '#lib/settings/settings-sections.ts';
import type { TaskSettingsChoices } from '#lib/tasks/task-bench-choices.ts';
import type { WatchedChecksState } from '#lib/watched-checks/watched-checks-view.ts';

export const settingsLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type SettingsLoaderProps = z.input<typeof settingsLoaderPropsSchema>;

/**
 * What each Settings section reads, so a section fetches only what it shows. Every load sends a
 * signed-out visitor to sign in before it reads anything.
 */
export interface SettingsLoader {
  /** The signed-in viewer every section shows under. */
  readonly viewer: (event: AuthPageLoadEvent) => Promise<{ viewer: Viewer }>;
  /** `/settings` itself: sends a signed-in viewer to the first section, so old links land somewhere sensible. */
  readonly index: (event: AuthPageLoadEvent) => Promise<never>;
  /** `passkeys` and `devices` are each `null` when Mission Control couldn't list them. */
  readonly security: (
    event: AuthPageLoadEvent,
  ) => Promise<{ passkeys: Passkey[] | null; devices: DeviceToken[] | null }>;
  /** `github` is the feed's state, `{ status: 'failed' }` when it couldn't be read; `null` only for a signed-out viewer, who is sent to sign in first. */
  readonly github: (
    event: AuthPageLoadEvent,
  ) => Promise<{ github: GithubFeedState | null }>;
  /** As `github`, with the App's webhook state for Settings › GitHub. */
  readonly githubIntegration: (event: AuthPageLoadEvent) => Promise<{
    github: GithubFeedState | null;
    webhook: GithubWebhookState;
  }>;
  /** The feed and the person's watch rules, `{ status: 'failed' }` when either couldn't be read. */
  readonly watchedChecks: (
    event: AuthPageLoadEvent,
  ) => Promise<{ watched: WatchedChecksState }>;
  /** The person's benches and what each watches, `{ status: 'failed' }` when they couldn't be read. */
  readonly benches: (
    event: AuthPageLoadEvent,
  ) => Promise<{ benches: BenchSettingsState }>;
  /** The person's benches, default bench and each bench's task limits, `taskSettings` `null` when Mission Control didn't send them. */
  readonly tasks: (
    event: AuthPageLoadEvent,
  ) => Promise<{ taskSettings: TaskSettingsChoices | null }>;
  /** What Mission Control stored for the briefing, whose budget Settings reads out. */
  readonly briefing: (
    event: AuthPageLoadEvent,
  ) => Promise<{ briefing: BriefingState }>;
}

export class MissionControlSettingsLoader implements SettingsLoader {
  private readonly auth: AuthPageLoader;
  private readonly feeds: GithubFeedLoader;
  private readonly briefings: BriefingLoader;
  private readonly githubWebhooks: GithubWebhookLoader;
  private readonly watchedChecksLoader: WatchedChecksLoader;
  private readonly benchSettings: BenchSettingsLoader;
  private readonly taskSettings: TaskSettingsLoader;

  constructor(props: SettingsLoaderProps) {
    const { apiBaseUrl } = settingsLoaderPropsSchema.parse(props);
    this.auth = new MissionControlAuthPageLoader({ apiBaseUrl });
    this.feeds = new MissionControlGithubFeedLoader({ apiBaseUrl });
    this.briefings = new MissionControlBriefingLoader({ apiBaseUrl });
    this.githubWebhooks = new MissionControlGithubWebhookLoader({ apiBaseUrl });
    this.watchedChecksLoader = new MissionControlWatchedChecksLoader({
      apiBaseUrl,
    });
    this.benchSettings = new MissionControlBenchSettingsLoader({ apiBaseUrl });
    this.taskSettings = new MissionControlTaskSettingsLoader({ apiBaseUrl });
  }

  readonly viewer = async (
    event: AuthPageLoadEvent,
  ): Promise<{ viewer: Viewer }> => {
    const { viewer } = shellDataSchema.parse(await event.parent());
    if (viewer === null) redirect(303, '/sign-in');
    return { viewer };
  };

  readonly index = async (event: AuthPageLoadEvent): Promise<never> => {
    await this.viewer(event);
    redirect(307, SettingsSections.first().href);
  };

  readonly security = async (
    event: AuthPageLoadEvent,
  ): Promise<{ passkeys: Passkey[] | null; devices: DeviceToken[] | null }> =>
    this.auth.security(event);

  readonly github = async (
    event: AuthPageLoadEvent,
  ): Promise<{ github: GithubFeedState | null }> => {
    await this.viewer(event);
    return { github: await this.feeds.read(event) };
  };

  readonly githubIntegration = async (
    event: AuthPageLoadEvent,
  ): Promise<{
    github: GithubFeedState | null;
    webhook: GithubWebhookState;
  }> => {
    await this.viewer(event);
    const [github, webhook] = await Promise.all([
      this.feeds.read(event),
      this.githubWebhooks.read(event),
    ]);
    return { github, webhook };
  };

  readonly watchedChecks = async (
    event: AuthPageLoadEvent,
  ): Promise<{ watched: WatchedChecksState }> => {
    await this.viewer(event);
    return { watched: await this.watchedChecksLoader.read(event) };
  };

  readonly benches = async (
    event: AuthPageLoadEvent,
  ): Promise<{ benches: BenchSettingsState }> => {
    await this.viewer(event);
    return { benches: await this.benchSettings.read(event) };
  };

  readonly tasks = async (
    event: AuthPageLoadEvent,
  ): Promise<{ taskSettings: TaskSettingsChoices | null }> => {
    await this.viewer(event);
    return { taskSettings: await this.taskSettings.read(event) };
  };

  readonly briefing = async (
    event: AuthPageLoadEvent,
  ): Promise<{ briefing: BriefingState }> => {
    await this.viewer(event);
    return { briefing: await this.briefings.read(event) };
  };
}
