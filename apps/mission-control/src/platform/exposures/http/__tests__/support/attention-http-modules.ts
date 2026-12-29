import { z } from 'zod';

import { NeedsYouMentionAttention } from '#src/agents/services/needs-you-mention-attention/needs-you-mention-attention.ts';
import { MentionsModule } from '#src/mentions/module.ts';
import { PushModule } from '#src/push/module.ts';
import { ReviewPicksModule } from '#src/review-picks/module.ts';

type MentionsProps = Parameters<typeof MentionsModule.on>[0];
type ReviewPicksProps = Parameters<typeof ReviewPicksModule.on>[0];
type PushProps = Parameters<typeof PushModule.on>[0];

const attentionHttpModulesPropsSchema = z.object({
  database: z.custom<PushProps['database']>(),
  liveEvents: z.custom<PushProps['liveEvents']>(),
  auth: z.custom<PushProps['auth']>(),
  config: z.custom<
    Pick<PushProps, 'webOrigin' | 'webPush' | 'apns'> & {
      mentions: MentionsProps['settings'];
    } & ReviewPicksProps['config']
  >(),
  integrations: z.custom<MentionsProps['integrations']>(),
  vaults: z.custom<MentionsProps['vaults']>(),
  connections: z.custom<MentionsProps['connections']>(),
  webhookEvents: z.custom<MentionsProps['webhookEvents']>(),
  workspaces: z.custom<MentionsProps['workspaces']>(),
  workspaceTimeZones: z.custom<MentionsProps['workspaceTimeZones']>(),
  workspaceSettings: z.custom<MentionsProps['workspaceSettings']>(),
  githubFeed: z.custom<ReviewPicksProps['feed']>(),
});

/** The HTTP modules that tell a person something needs them: pushes, mentions and review picks, wired from what the full composition holds. */
export class AttentionHttpModules {
  readonly push: PushModule;
  readonly mentions: MentionsModule;
  readonly reviewPicks: ReviewPicksModule;

  constructor(input: z.input<typeof attentionHttpModulesPropsSchema>) {
    const props = attentionHttpModulesPropsSchema.parse(input);
    this.push = PushModule.on({
      database: props.database,
      liveEvents: props.liveEvents,
      auth: props.auth,
      webOrigin: props.config.webOrigin,
      webPush: props.config.webPush,
      apns: props.config.apns,
    });
    this.mentions = MentionsModule.on({
      database: props.database,
      integrations: props.integrations,
      vaults: props.vaults,
      connections: props.connections,
      webhookEvents: props.webhookEvents,
      attention: NeedsYouMentionAttention.on({
        database: props.database,
        liveEvents: props.liveEvents,
      }),
      identity: props.auth.identity,
      workspaces: props.workspaces,
      workspaceTimeZones: props.workspaceTimeZones,
      workspaceSettings: props.workspaceSettings,
      settings: props.config.mentions,
    });
    this.reviewPicks = ReviewPicksModule.on({
      database: props.database,
      config: props.config,
      liveEvents: props.liveEvents,
      feed: props.githubFeed,
      identity: props.auth.identity,
      workspaces: props.workspaces,
      workspaceTimeZones: props.workspaceTimeZones,
      workspaceSettings: props.workspaceSettings,
    });
  }
}
