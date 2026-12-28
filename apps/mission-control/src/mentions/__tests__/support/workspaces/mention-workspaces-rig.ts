import type { Mention } from '@dash/integrations-core';
import { z } from 'zod';

import { DrizzleConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import { SeededConnection } from '#src/connections/__tests__/support/workspaces/seeded-connection.ts';
import { RecordingMentionAttention } from '#src/mentions/__tests__/support/classification/recording-mention-attention.ts';
import type { MentionsDatabase } from '#src/mentions/__tests__/support/mentions-database.ts';
import {
  ScriptedGithubReader,
  ScriptedJiraReader,
} from '#src/mentions/__tests__/support/scripted-mention-readers.ts';
import { StoringMentionCollection } from '#src/mentions/services/mention-collection/mention-collection.ts';
import { WebhookMentionDeliveries } from '#src/mentions/services/mention-deliveries/mention-deliveries.ts';
import { RuledMentionNoiseFilter } from '#src/mentions/services/mention-noise-filter/mention-noise-filter.ts';
import { TrackedMentionSync } from '#src/mentions/services/mention-sync/mention-sync.ts';

export const installationId = '777';

const mentionWorkspacesRigPropsSchema = z.object({
  store: z.custom<MentionsDatabase>(),
});

/** Scheduled reads and webhook deliveries over a real database, each answering the mentions the test writes. */
export class MentionWorkspacesRig {
  readonly github = new ScriptedGithubReader();
  readonly jira = new ScriptedJiraReader();
  private readonly store: MentionsDatabase;

  constructor(props: z.input<typeof mentionWorkspacesRigPropsSchema>) {
    this.store = mentionWorkspacesRigPropsSchema.parse(props).store;
  }

  /** An app installation the workspace owns, recorded under `installationId`. */
  async install(workspaceId: string): Promise<string> {
    return SeededConnection.in(this.store.database, {
      workspaceId,
      provider: 'github',
      kind: 'owned',
      installationId,
      accountExternalId: '9919',
      accountLogin: 'acme-widgets',
      accountKind: 'organization',
      accountUrl: 'https://github.com/acme-widgets',
      settingsUrl: 'https://github.com/settings',
      repositorySelection: 'all',
    });
  }

  /** Runs the scheduled read of one guest connection. */
  async read(connectionId: string): Promise<void> {
    const sync = new TrackedMentionSync({
      githubReader: this.github,
      githubVault: {
        open: async () => ({
          organization: 'acme-widgets',
          viewerLogin: 'ada-example',
          token: 'synthetic-pat',
        }),
      },
      jiraReader: this.jira,
      jiraVault: {
        open: async () => ({
          site: 'example.atlassian.net',
          email: 'ada@example.com',
          token: 'synthetic-token',
        }),
      },
      targets: this.store.targets,
      pauses: {
        pausedUntil: async () => null,
        pause: async () => undefined,
      },
      collection: this.collection(),
    });
    await sync.syncConnection({ connectionId });
  }

  /** Delivers a webhook of the installation whose text reads as `written`, and answers how many mentions were new. */
  async deliver(written: Mention[]): Promise<number> {
    const { database } = this.store;
    return new WebhookMentionDeliveries({
      reader: { read: () => written },
      payloads: { payload: async () => ({}) },
      people: this.store.people,
      mentions: this.store.mentions,
      connections: new DrizzleConnectionRepository({ database }),
      collection: this.collection(),
    }).collectFrom({
      provider: 'github',
      deliveryId: 'delivery-1',
      event: 'issue_comment',
      action: 'created',
      installationId,
      installationChange: null,
    });
  }

  /** Every stored mention's person and workspace. */
  async kept(): Promise<unknown[]> {
    const result = await this.store.database.system.execute(
      'select user_id as "userId", workspace_id as "workspaceId" from mention order by user_id, workspace_id',
    );
    return result.rows;
  }

  private collection(): StoringMentionCollection {
    return new StoringMentionCollection({
      filter: new RuledMentionNoiseFilter(),
      mentions: this.store.mentions,
      attention: new RecordingMentionAttention(),
    });
  }
}
