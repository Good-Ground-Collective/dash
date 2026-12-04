import type { SiteMentionReader } from '@dash/integrations-core';

import { InMemoryRateLimitPauses } from '#src/connections/__tests__/support/in-memory-rate-limit-pauses.ts';
import { InMemoryMentionTargets } from '#src/mentions/__tests__/support/in-memory-mention-targets.ts';
import { InMemoryMentions } from '#src/mentions/__tests__/support/in-memory-mentions.ts';
import {
  ScriptedGithubReader,
  ScriptedJiraReader,
} from '#src/mentions/__tests__/support/scripted-mention-readers.ts';
import { SyntheticMentionTargets } from '#src/mentions/__tests__/support/synthetic-mention-targets.ts';
import type { MentionTarget } from '#src/mentions/contracts/mention-target.ts';
import { RecordingMentionAttention } from '#src/mentions/__tests__/support/classification/recording-mention-attention.ts';
import { StoringMentionCollection } from '#src/mentions/services/mention-collection/mention-collection.ts';
import { RuledMentionNoiseFilter } from '#src/mentions/services/mention-noise-filter/mention-noise-filter.ts';
import { TrackedMentionSync } from '#src/mentions/services/mention-sync/mention-sync.ts';

export const sevenDaysAgo = '2026-11-24T12:00:00.000Z';

/** Everything a mention sync reads and writes, in memory, with Ada's GitHub and Jira connections. */
export class MentionSyncRig {
  readonly github = new ScriptedGithubReader();
  readonly jira = new ScriptedJiraReader();
  readonly mentions = new InMemoryMentions();
  readonly pauses = new InMemoryRateLimitPauses();
  targets = new InMemoryMentionTargets({
    connections: [
      SyntheticMentionTargets.github(),
      SyntheticMentionTargets.jira(),
    ],
  });

  /** A sync over the rig. `readable` names the providers an integration reads, all by default; `vaultsOpen: false` makes every stored token unreadable. */
  build(
    props: {
      vaultsOpen?: boolean;
      readable?: readonly MentionTarget['provider'][];
      jiraReader?: SiteMentionReader;
    } = {},
  ): TrackedMentionSync {
    const opens = props.vaultsOpen !== false;
    const readable = props.readable ?? ['github', 'jira'];
    const reads = (provider: MentionTarget['provider']) =>
      readable.includes(provider);
    return new TrackedMentionSync({
      githubReader: reads('github') ? this.github : null,
      githubVault: reads('github')
        ? {
            open: async () =>
              opens
                ? {
                    organization: 'acme-widgets',
                    viewerLogin: 'ada',
                    token: 'synthetic-pat',
                  }
                : null,
          }
        : null,
      jiraReader: reads('jira') ? (props.jiraReader ?? this.jira) : null,
      jiraVault: reads('jira')
        ? {
            open: async () =>
              opens
                ? {
                    site: 'example.atlassian.net',
                    email: 'ada@example.com',
                    token: 'synthetic-token',
                  }
                : null,
          }
        : null,
      targets: this.targets,
      pauses: this.pauses,
      collection: new StoringMentionCollection({
        filter: new RuledMentionNoiseFilter(),
        mentions: this.mentions,
        attention: new RecordingMentionAttention(),
      }),
    });
  }

  withTargets(...connections: MentionTarget[]): void {
    this.targets = new InMemoryMentionTargets({ connections });
  }
}
