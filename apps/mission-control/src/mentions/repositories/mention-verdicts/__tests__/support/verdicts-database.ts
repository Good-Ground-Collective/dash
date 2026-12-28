import {
  MentionsDatabase,
  mentionConnections,
  mentionPeople,
} from '#src/mentions/__tests__/support/mentions-database.ts';
import { SyntheticMentions } from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import type { StoredMention } from '#src/mentions/contracts/stored-mention.ts';
import { DrizzleMentionSpendRepository } from '#src/mentions/repositories/mention-spend/mention-spend-repository.ts';
import {
  DrizzleMentionVerdictRepository,
  type NewMentionVerdict,
} from '#src/mentions/repositories/mention-verdicts/mention-verdict-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export const decidedAt = new Date('2026-12-02T10:00:00.000Z');

export const classified: Extract<NewMentionVerdict, { outcome: 'classified' }> =
  {
    outcome: 'classified',
    actionableProbability: 0.4,
    urgencyScore: 1.2,
    urgency: 2,
    urgencyProbabilities: [0.1, 0.6, 0.2, 0.05, 0.05],
    model: 'gpt-6-luna',
    decidedAt,
  };

export const failed: NewMentionVerdict = {
  outcome: 'unclassified',
  fallbackReason: 'failed',
  decidedAt,
};

const firstExternalId = 'example.atlassian.net/comment/1';

/** A migrated database holding Ada with a Jira site, and the repositories over it. */
export class VerdictsDatabase {
  readonly store: MentionsDatabase;
  readonly verdicts: DrizzleMentionVerdictRepository;
  readonly spend: DrizzleMentionSpendRepository;

  private constructor(props: { store: MentionsDatabase }) {
    this.store = props.store;
    this.verdicts = new DrizzleMentionVerdictRepository({
      database: props.store.database,
    });
    this.spend = new DrizzleMentionSpendRepository({
      database: props.store.database,
    });
  }

  /** Empties the database to Ada and her Jira site. */
  async reset(): Promise<void> {
    await this.store.reset();
    await this.store.database.system.execute('delete from mention_spend');
    await this.store.addJiraSite({
      id: mentionConnections.jiraSite,
      connectedBy: mentionPeople.ada,
      accountId: 'acct-ada',
    });
  }

  /** Stores a Jira mention for Ada under the id, or the first one by default, and answers it as stored. Storing the same id again with other text is an edit. */
  readonly mention = async (
    props: {
      externalId?: string;
      text?: string;
      createdAt?: string;
    } = {},
  ): Promise<StoredMention> => {
    const externalId = props.externalId ?? firstExternalId;
    const base = SyntheticMentions.jira({ externalId });
    await this.store.mentions.store({
      workspaceId: foundingWorkspaceId,
      userId: mentionPeople.ada,
      connectionId: mentionConnections.jiraSite,
      mentions: [
        {
          ...base,
          text: props.text ?? base.text,
          createdAt: props.createdAt ?? base.createdAt,
        },
      ],
    });
    const held = (
      await this.store.mentions.forUser({
        workspaceId: foundingWorkspaceId,
        userId: mentionPeople.ada,
      })
    ).find((mention) => mention.externalId === externalId);
    if (held === undefined) throw new TypeError('The mention was not stored');
    return held;
  };

  /** Stores a Jira mention for Ada under the id and judges it at `decidedAt`, then records her override at `overriddenAt` when one is given. */
  readonly judged = async (props: {
    externalId: string;
    decidedAt: Date;
    overriddenAt?: Date;
  }): Promise<StoredMention> => {
    const held = await this.mention({ externalId: props.externalId });
    await this.verdicts.settle({
      workspaceId: foundingWorkspaceId,
      mentionId: held.id,
      verdict: { ...classified, decidedAt: props.decidedAt },
    });
    if (props.overriddenAt !== undefined) {
      await this.verdicts.override({
        workspaceId: foundingWorkspaceId,
        userId: mentionPeople.ada,
        mentionId: held.id,
        override: 'show',
        at: props.overriddenAt,
      });
    }
    return held;
  };

  readonly settle = async (
    held: StoredMention,
    verdict: NewMentionVerdict = classified,
  ) =>
    this.verdicts.settle({
      workspaceId: held.workspaceId,
      mentionId: held.id,
      verdict,
    });

  readonly verdictOf = async (held: StoredMention) =>
    this.verdicts.find({
      workspaceId: held.workspaceId,
      mentionId: held.id,
    });

  /** Marks the mention classified at `decidedAt`, with the text it held then. */
  readonly markClassified = async (held: StoredMention) =>
    this.store.mentions.markClassified({
      workspaceId: held.workspaceId,
      id: held.id,
      text: held.text,
      at: decidedAt,
    });

  async close(): Promise<void> {
    await this.store.close();
  }

  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<VerdictsDatabase> {
    return new VerdictsDatabase({ store: await MentionsDatabase.open(props) });
  }

  /** The database once the suite has opened it. */
  static required(opened: VerdictsDatabase | undefined): VerdictsDatabase {
    if (opened === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run repository tests');
    }
    return opened;
  }
}
