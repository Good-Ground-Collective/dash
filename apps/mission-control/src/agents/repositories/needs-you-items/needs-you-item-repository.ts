import type { and } from 'drizzle-orm';
import { z } from 'zod';

import type { AgentHeartbeatQuestion } from '#src/agents/contracts/agent-heartbeat.ts';
import type {
  AgentNeedsYouItem,
  MajorBreakNeedsYouItem,
  NeedsYouItem,
} from '#src/agents/contracts/needs-you-item.ts';
import type { AgentNeedsYouKind } from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';
import type { NeedsYouResolvedReason } from '#src/agents/definitions/needs-you-resolved-reason/needs-you-resolved-reason.ts';
import {
  type DismissalOutcome,
  type DismissedRequestScope,
  NeedsYouItemDismissals,
} from '#src/agents/repositories/needs-you-item-dismissals/needs-you-item-dismissals.ts';
import {
  type AgentQuestionRecord,
  NeedsYouItemDiagnostics,
  type RetiredItemCounts,
} from '#src/agents/repositories/needs-you-items/needs-you-item-diagnostics.ts';
import type { ArtifactCardDismissal } from '#src/agents/repositories/needs-you-item-artifact-cards/needs-you-item-artifact-card-results.ts';
import { DrizzleNeedsYouItemArtifactCards } from '#src/agents/repositories/needs-you-item-artifact-cards/needs-you-item-artifact-cards.ts';
import { NeedsYouItemListing } from '#src/agents/repositories/needs-you-items/needs-you-item-listing.ts';
import {
  type AgentItemFinder,
  NeedsYouItemLookup,
} from '#src/agents/repositories/needs-you-items/needs-you-item-lookup.ts';
import {
  type MajorBreakRead,
  type MajorBreakReplacement,
  NeedsYouItemMajorBreaks,
} from '#src/agents/repositories/needs-you-items/needs-you-item-major-breaks.ts';
import { NeedsYouItemResolving } from '#src/agents/repositories/needs-you-items/needs-you-item-resolving.ts';
import { NeedsYouItemOpening } from '#src/agents/repositories/needs-you-item-opening/needs-you-item-opening.ts';
import { NeedsYouItemSessions } from '#src/agents/repositories/needs-you-items/needs-you-item-sessions.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

const drizzleNeedsYouItemPropsSchema = z.object({
  database: z.custom<Database>(),
  thumbnailOrigin: z
    .url()
    .nullable()
    .default(null)
    .describe('Where artifact thumbnails are served from.'),
});

export interface NeedsYouItemRepository extends AgentItemFinder {
  /** Opens an item of `kind` for the session or subagent unless it already has an open one, and answers `null` when it has. A subagent's item is not opened once its session's own row has ended; a session-level item is, so a caller that must not open one for an ended session checks the answer of `lockParent` itself. The caller takes that row's lock first with `lockParent`, before any item write, so no item row lock is ever held before the session row lock; `open` reads the row again under the same lock, and the session's ending heartbeat either comes first or finds the item and resolves it. The item belongs to `workspaceId`, the reporting account's workspace. A session is its `(reportedBy, sessionId)`. Runs on `transaction` when given. */
  open(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    question: AgentHeartbeatQuestion | null;
    kind: AgentNeedsYouKind;
    workspaceId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem | null>;
  /** Locks the session's own row `FOR SHARE` until `transaction` ends, so its ending heartbeat's upsert waits, and when `agentId` names a subagent then that subagent's own row too, after the session's. Call it before the first item write of a subagent's or question's state, so the row locks always come before any item row lock. Answers whether the session's row, or the named subagent's, has ended, `false` when there is no such row. Runs on `transaction` when given. */
  lockParent(props: {
    reportedBy: string;
    sessionId: string;
    agentId?: string | null | undefined;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<boolean>;
  /** Resolves the open item of one session or subagent for `reason`, and answers it, or nothing when it had none or it is among the ids in `sparing`. Runs on `transaction` when given. */
  resolveOne(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    sparing?: readonly string[] | undefined;
    reason: NeedsYouResolvedReason;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem[]>;
  /** Resolves the item with this id for `reason` when it is still open, and answers it, or nothing when it is already resolved or does not exist. Unlike `resolveOne` it never touches another item of the same session. Runs on `transaction` when given. */
  resolveItem(props: {
    id: string;
    reason: NeedsYouResolvedReason;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem[]>;
  /** Resolves every open item of a session and its subagents for `reason`, except the ids in `sparing`. Runs on `transaction` when given. */
  resolveSession(props: {
    reportedBy: string;
    sessionId: string;
    sparing?: readonly string[] | undefined;
    reason: NeedsYouResolvedReason;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem[]>;
  /** Resolves the open `stopped_responding` item of a session for `reason`, and answers it, or nothing when it had none. Runs on `transaction` when given. */
  resolveStopped(props: {
    reportedBy: string;
    sessionId: string;
    reason: NeedsYouResolvedReason;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem[]>;
  /** Dismisses the open `stopped_responding` item with this id, which resolves it for good as `dismissed`, and answers it, or nothing when it is not open or is of another kind. A later loss of the session opens a new item, as `open` does for any resolved one. Runs on `transaction` when given. */
  dismissStopped(props: {
    id: string;
    workspaceId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem[]>;
  /** Clears the item from the Needs you of each of `userIds` for good, on every device, without resolving it or telling its agent anything: it stays open for everyone else and for the agent, and a heartbeat that repeats the same request neither reopens nor shows it, while a later request is a new item. Answers `recorded` when the item was newly cleared for any of them and `already` when they all had cleared it. Records nothing and answers `asked` when a mailbox question is open and linked to the item, checking that and inserting in one transaction that locks the item row, as the question linker does, so a question linked meanwhile is not missed. Runs on `transaction` when given, else in one of its own. */
  dismissFor(props: {
    id: string;
    userIds: readonly string[];
    workspaceId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<DismissalOutcome>;
  /** Resolves as `answered` the open request of one session or subagent that `userId` dismissed, when it asked something other than `question` and has no open mailbox question linked to it, and answers it, or nothing when there is no such item. A request the person dismissed holds the session's open slot, so the agent's next, different request could not open until this closes it; the same question repeated leaves it dismissed. The caller takes `lockParent` first. Runs on `transaction` when given. */
  resolveDismissed(props: DismissedRequestScope): Promise<AgentNeedsYouItem[]>;
  /** Makes the person's open `major_break` items for the connection match one read: opens an item for each `broken` workflow that has none open, leaves one that has as it is, and resolves each open item `isOver` says is over, or whose workflow has no failing run since `idleBefore` (an item's last failing run is kept, and a read that shows a newer one advances it). Runs on `transaction` when given, else in one of its own. */
  replaceMajorBreaks(
    props: MajorBreakRead & { transaction?: DatabaseExecutor | undefined },
  ): Promise<MajorBreakReplacement>;
  /** Closes the artifact to look at card for `userId` when it is theirs, and answers the card, or `notFound` for an id that is no such card of theirs in the workspace. A card already closed is answered as it is. */
  dismissArtifactCard(props: {
    id: string;
    userId: string;
    workspaceId: string;
  }): Promise<ArtifactCardDismissal>;
  /** The 100 newest open items of the workspace in each group, newest first: every agent item, and only `userId`'s own major break and mention items, leaving out the agent items `userId` dismissed unless an open mailbox question is linked to them; and separately the 100 newest lost agents and the 100 newest of `userId`'s own artifacts to look at. Each agent item carries `where` from its session as it is now, as do the items `open` and the resolve methods answer. */
  listOpen(props: {
    userId: string;
    workspaceId: string;
  }): Promise<NeedsYouItem[]>;
  /** The person's open major break items for the connection, newest first. */
  openMajorBreaks(props: {
    userId: string;
    workspaceId: string;
    connectionId: string;
  }): Promise<MajorBreakNeedsYouItem[]>;
  /** Every agent question of the workspace opened since `since` or still open, newest first, at most 200, each with why it closed. Needs you lists agent items for everyone in the workspace, and so does this. */
  agentQuestionsSince(props: {
    workspaceId: string;
    since: Date;
  }): Promise<AgentQuestionRecord[]>;
  /** How many of the workspace's lost agents, which Needs you lists for everyone in it, and how many of the person's Jira due issues there were opened since `since`. Neither is raised any more. */
  retiredSince(props: {
    userId: string;
    workspaceId: string;
    since: Date;
  }): Promise<RetiredItemCounts>;
}

/** What the repository method `Method` takes. */
type Props<Method extends keyof NeedsYouItemRepository> = Parameters<
  NeedsYouItemRepository[Method]
>[0];

export class DrizzleNeedsYouItemRepository implements NeedsYouItemRepository {
  private readonly database: Database;
  private readonly thumbnailOrigin: string | null;
  private readonly artifactCards: DrizzleNeedsYouItemArtifactCards;

  constructor(props: z.input<typeof drizzleNeedsYouItemPropsSchema>) {
    const parsed = drizzleNeedsYouItemPropsSchema.parse(props);
    this.database = parsed.database;
    this.thumbnailOrigin = parsed.thumbnailOrigin;
    this.artifactCards = new DrizzleNeedsYouItemArtifactCards({
      database: parsed.database,
      thumbnailOrigin: parsed.thumbnailOrigin,
    });
  }

  async open(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    question: AgentHeartbeatQuestion | null;
    kind: AgentNeedsYouKind;
    workspaceId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem | null> {
    return this.within(props, (executor) =>
      NeedsYouItemOpening.open({ ...props, executor }),
    );
  }

  async replaceMajorBreaks(
    props: MajorBreakRead & { transaction?: DatabaseExecutor | undefined },
  ): Promise<MajorBreakReplacement> {
    return this.within(props, (executor) =>
      NeedsYouItemMajorBreaks.replace({ ...props, executor }),
    );
  }

  async lockParent(props: Props<'lockParent'>): Promise<boolean> {
    return NeedsYouItemSessions.lockedEnded({
      executor: props.transaction ?? this.database.system,
      reportedBy: props.reportedBy,
      sessionId: props.sessionId,
      agentId: props.agentId ?? null,
    });
  }

  async resolveOne(props: Props<'resolveOne'>): Promise<AgentNeedsYouItem[]> {
    return this.resolveWhere(
      NeedsYouItemResolving.oneOf(props),
      props.reason,
      props.transaction ?? this.database.system,
    );
  }

  async resolveItem(props: Props<'resolveItem'>): Promise<AgentNeedsYouItem[]> {
    return this.resolveWhere(
      NeedsYouItemResolving.agentItem(props),
      props.reason,
      props.transaction ?? this.database.system,
    );
  }

  async resolveSession(
    props: Props<'resolveSession'>,
  ): Promise<AgentNeedsYouItem[]> {
    return this.resolveWhere(
      NeedsYouItemResolving.sessionOf(props),
      props.reason,
      props.transaction ?? this.database.system,
    );
  }

  async resolveStopped(
    props: Props<'resolveStopped'>,
  ): Promise<AgentNeedsYouItem[]> {
    return this.resolveWhere(
      NeedsYouItemResolving.stoppedOf(props),
      props.reason,
      props.transaction ?? this.database.system,
    );
  }

  async findAgentItem(
    props: Props<'findAgentItem'>,
  ): Promise<AgentNeedsYouItem | null> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      NeedsYouItemLookup.agentItem({ ...props, executor: tx }),
    );
  }

  async dismissStopped(
    props: Props<'dismissStopped'>,
  ): Promise<AgentNeedsYouItem[]> {
    return this.within(props, (executor) =>
      this.resolveWhere(
        NeedsYouItemResolving.stoppedItem(props),
        'dismissed',
        executor,
      ),
    );
  }

  async dismissFor(props: Props<'dismissFor'>): Promise<DismissalOutcome> {
    return this.within(props, (executor) =>
      NeedsYouItemDismissals.record({ ...props, executor }),
    );
  }

  async resolveDismissed(
    props: Parameters<NeedsYouItemRepository['resolveDismissed']>[0],
  ): Promise<AgentNeedsYouItem[]> {
    return NeedsYouItemDismissals.supersede({
      ...props,
      executor: props.transaction ?? this.database.system,
    });
  }

  async dismissArtifactCard(
    props: Props<'dismissArtifactCard'>,
  ): Promise<ArtifactCardDismissal> {
    return this.artifactCards.dismiss(props);
  }

  async listOpen(props: {
    userId: string;
    workspaceId: string;
  }): Promise<NeedsYouItem[]> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      NeedsYouItemListing.openFor({
        ...props,
        executor: tx,
        thumbnailOrigin: this.thumbnailOrigin,
      }),
    );
  }

  async openMajorBreaks(
    props: Parameters<NeedsYouItemRepository['openMajorBreaks']>[0],
  ): Promise<MajorBreakNeedsYouItem[]> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      NeedsYouItemMajorBreaks.openFor({ ...props, executor: tx }),
    );
  }

  async agentQuestionsSince(
    props: Parameters<NeedsYouItemRepository['agentQuestionsSince']>[0],
  ): Promise<AgentQuestionRecord[]> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      NeedsYouItemDiagnostics.questionsSince({ ...props, executor: tx }),
    );
  }

  async retiredSince(
    props: Parameters<NeedsYouItemRepository['retiredSince']>[0],
  ): Promise<RetiredItemCounts> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      NeedsYouItemDiagnostics.retiredSince({ ...props, executor: tx }),
    );
  }

  /** Runs `work` on the caller's transaction, else in one of the workspace's own. */
  private async within<T>(
    scope: {
      transaction?: DatabaseExecutor | undefined;
      workspaceId: string;
    },
    work: (executor: DatabaseExecutor) => Promise<T>,
  ): Promise<T> {
    if (scope.transaction !== undefined) return work(scope.transaction);
    return this.database.inWorkspace(scope.workspaceId, work);
  }

  private async resolveWhere(
    scope: ReturnType<typeof and>,
    reason: NeedsYouResolvedReason,
    executor: DatabaseExecutor,
  ): Promise<AgentNeedsYouItem[]> {
    return NeedsYouItemResolving.open({
      executor,
      scope,
      reason,
    });
  }
}
