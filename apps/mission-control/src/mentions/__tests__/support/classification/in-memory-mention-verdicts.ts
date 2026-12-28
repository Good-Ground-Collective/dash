import { z } from 'zod';

import type {
  MentionVerdict,
  MentionVerdictOverride,
} from '#src/mentions/contracts/mention-verdict.ts';
import { MentionRetryRule } from '#src/mentions/definitions/mention-retry-rule/mention-retry-rule.ts';
import type { InMemoryMentions } from '#src/mentions/__tests__/support/in-memory-mentions.ts';
import type {
  JudgedMention,
  MentionVerdictRepository,
  NewMentionVerdict,
} from '#src/mentions/repositories/mention-verdicts/mention-verdict-repository.ts';
import type { PendingMention } from '#src/mentions/repositories/mention-verdicts/due-mention-query.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const inMemoryMentionVerdictsPropsSchema = z.object({
  mentions: z.custom<InMemoryMentions>(),
  members: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** Verdicts in memory, one per mention, keeping the person's override when a mention is judged again as the database does. */
export class InMemoryMentionVerdicts implements MentionVerdictRepository {
  readonly kept = new Map<string, MentionVerdict>();
  private readonly mentions: InMemoryMentions;
  private readonly members: Pick<WorkspaceRepository, 'membership'>;

  constructor(props: z.input<typeof inMemoryMentionVerdictsPropsSchema>) {
    const parsed = inMemoryMentionVerdictsPropsSchema.parse(props);
    this.mentions = parsed.mentions;
    this.members = parsed.members;
  }

  async pending(props: {
    limit: number;
    maxFailedAttempts: number;
    retryUnjudged: boolean;
    now: Date;
  }): Promise<PendingMention[]> {
    const memberships = await Promise.all(
      this.mentions.kept.map((mention) => this.members.membership(mention)),
    );
    return this.mentions.kept
      .filter((_, index) => memberships[index] !== null)
      .filter(
        (mention) =>
          mention.classifiedAt === null &&
          MentionRetryRule.isDue({
            verdict: this.kept.get(mention.id) ?? null,
            ...props,
          }),
      )
      .toSorted(
        (a, b) =>
          (this.kept.get(a.id)?.decidedAt.getTime() ?? -Infinity) -
            (this.kept.get(b.id)?.decidedAt.getTime() ?? -Infinity) ||
          b.mentionedAt.getTime() - a.mentionedAt.getTime(),
      )
      .slice(0, props.limit)
      .map(({ id, workspaceId }) => ({ mentionId: id, workspaceId }));
  }

  async settle(props: {
    mentionId: string;
    verdict: NewMentionVerdict;
  }): Promise<MentionVerdict> {
    const earlier = this.kept.get(props.mentionId);
    const { verdict } = props;
    const judged = verdict.outcome === 'classified';
    const failed = !judged && verdict.fallbackReason === 'failed';
    const settled: MentionVerdict = {
      mentionId: props.mentionId,
      outcome: verdict.outcome,
      fallbackReason: judged ? null : verdict.fallbackReason,
      actionableProbability: judged ? verdict.actionableProbability : null,
      urgencyScore: judged ? verdict.urgencyScore : null,
      urgency: judged ? verdict.urgency : null,
      urgencyProbabilities: judged ? verdict.urgencyProbabilities : null,
      model: judged ? verdict.model : null,
      attempts: judged
        ? 0
        : (earlier?.attempts ?? 0) +
          (failed &&
          earlier?.decidedAt.getTime() !== verdict.decidedAt.getTime()
            ? 1
            : 0),
      decidedAt: verdict.decidedAt,
      override: earlier?.override ?? null,
      overriddenAt: earlier?.overriddenAt ?? null,
    };
    this.kept.set(props.mentionId, settled);
    return settled;
  }

  async find(props: { mentionId: string }): Promise<MentionVerdict | null> {
    return this.kept.get(props.mentionId) ?? null;
  }

  async override(props: {
    userId: string;
    workspaceId: string;
    mentionId: string;
    override: MentionVerdictOverride | null;
    at: Date;
  }): Promise<JudgedMention | null> {
    const mention = this.heldIn(props).find(({ id }) => id === props.mentionId);
    const verdict = this.kept.get(props.mentionId);
    if (mention === undefined || verdict === undefined) {
      return null;
    }
    const updated: MentionVerdict = {
      ...verdict,
      override: props.override,
      overriddenAt: props.override === null ? null : props.at,
    };
    this.kept.set(props.mentionId, updated);
    return { mention, verdict: updated };
  }

  async recent(props: {
    userId: string;
    workspaceId: string;
    limit: number;
  }): Promise<JudgedMention[]> {
    return this.heldIn(props)
      .flatMap((mention) => {
        const verdict = this.kept.get(mention.id);
        return verdict === undefined ? [] : [{ mention, verdict }];
      })
      .toSorted(
        (a, b) =>
          b.mention.mentionedAt.getTime() - a.mention.mentionedAt.getTime(),
      )
      .slice(0, props.limit);
  }

  async decidedSince(props: {
    userId: string;
    workspaceId: string;
    since: Date;
    limit: number;
  }): Promise<JudgedMention[]> {
    return this.heldIn(props)
      .flatMap((mention) => {
        const verdict = this.kept.get(mention.id);
        return verdict === undefined ||
          InMemoryMentionVerdicts.decided(verdict) < props.since.getTime()
          ? []
          : [{ mention, verdict }];
      })
      .toSorted(
        (a, b) =>
          InMemoryMentionVerdicts.decided(b.verdict) -
          InMemoryMentionVerdicts.decided(a.verdict),
      )
      .slice(0, props.limit);
  }

  private heldIn(props: { userId: string; workspaceId: string }) {
    return this.mentions.kept.filter(
      ({ userId, workspaceId }) =>
        userId === props.userId && workspaceId === props.workspaceId,
    );
  }

  private static decided(verdict: MentionVerdict): number {
    return (verdict.overriddenAt ?? verdict.decidedAt).getTime();
  }
}
