import { AsyncResource } from 'node:async_hooks';

import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import { needsYouResolvedDataSchema } from '#src/push/contracts/needs-you-resolved-data.ts';
import { questionClosedDataSchema } from '#src/push/contracts/question-closed-data.ts';
import { needsYouOpenedDataSchema } from '#src/push/contracts/needs-you-opened-data.ts';
import type { PushDeliveryWorkflows } from '#src/push/services/push-delivery-workflows/push-delivery-workflows.ts';
import { PermissionNotifications } from '#src/push/services/needs-you-notifications/permission-notifications.ts';
import { NeedsYouNotifications } from '#src/push/services/needs-you-notifications/needs-you-notifications.ts';

/** Item kinds that reach people on a page they already check, or that ask nothing of them, and so are never pushed. `jira_due_issue` stays silent because the retired kind can still appear on leftover rows and events. `artifact_to_look_at` is the quiet card for something an agent made without a question. */
const silentKinds: ReadonlySet<string> = new Set([
  'artifact_to_look_at',
  'jira_due_issue',
  'stopped_responding',
]);

const needsYouPushBridgePropsSchema = z.object({
  liveEvents: z.custom<LiveEvents>(),
  workflows: z.custom<Pick<PushDeliveryWorkflows, 'deliver' | 'clear'>>(),
  webOrigin: z.url(),
});

export interface NeedsYouPushBridge {
  /** Starts listening for `needs-you.opened`, `needs-you.resolved` and `question.closed` events from now on, and holds them until `release`. */
  start(): void;
  /** Queues a push or a clear for every event held since `start`, and for each one after it as it arrives. */
  release(): void;
}

/**
 * Turns Needs you items opened anywhere in Mission Control into push notifications for their
 * owner. It listens to the live event stream rather than to the code that opens items, so an
 * item opened by any module is pushed, except the kinds in `silentKinds`. An item is pushed
 * once, but each permission ask listed on it is pushed on its own, keyed by its question,
 * because the person has to answer it before it expires. An opened item's event names the item's
 * workspace, which delivery checks the person is still in; one that names none is logged and not
 * pushed. A clear is queued without that check. Events for the whole workspace send
 * nothing, and neither does an item of a silent kind: a lost session, which is on the Agents
 * page the person already checks, an artifact to look at, which asks nothing of them, or a
 * retired Jira due issue.
 *
 * It also withdraws a push from iPhones when the item resolves (`needs-you.resolved`, except
 * for silent kinds) or its question closes (`question.closed`), by queueing a clear of the
 * collapse id.
 *
 * It listens before the workflow queue exists and holds what it hears until `release`. Events
 * are handled outside the context of whoever published them: an item opened inside a DBOS
 * step, as the watchdog does, could not start a workflow from there.
 */
export class LiveNeedsYouPushBridge implements NeedsYouPushBridge {
  private readonly liveEvents: LiveEvents;
  private readonly workflows: Pick<PushDeliveryWorkflows, 'deliver' | 'clear'>;
  private readonly webOrigin: string;
  private held: LiveEvent[] | null = [];
  private detached: ((event: LiveEvent) => void) | null = null;

  constructor(props: z.input<typeof needsYouPushBridgePropsSchema>) {
    const parsed = needsYouPushBridgePropsSchema.parse(props);
    this.liveEvents = parsed.liveEvents;
    this.workflows = parsed.workflows;
    this.webOrigin = parsed.webOrigin;
  }

  start(): void {
    const detached = AsyncResource.bind((event: LiveEvent) => {
      void this.handle(event);
    });
    this.detached = detached;
    this.liveEvents.subscribe((event) => {
      if (this.held === null) {
        detached(event);
      } else {
        this.held.push(event);
      }
    });
  }

  release(): void {
    const held = this.held ?? [];
    this.held = null;
    for (const event of held) {
      this.detached?.(event);
    }
  }

  private async handle(event: LiveEvent): Promise<void> {
    if (event.audience.kind !== 'person') {
      return;
    }
    const { userId } = event.audience;

    if (event.type === 'needs-you.resolved') {
      await this.clearResolved({ userId, data: event.data });
      return;
    }
    if (event.type === 'question.closed') {
      await this.clearClosed({ userId, data: event.data });
      return;
    }
    if (event.type === 'needs-you.opened') {
      await this.deliverOpened({
        userId,
        workspaceId: event.audience.workspaceId,
        event,
      });
    }
  }

  private async deliverOpened(props: {
    userId: string;
    workspaceId: string | undefined;
    event: LiveEvent;
  }): Promise<void> {
    const { userId, workspaceId, event } = props;
    const opened = needsYouOpenedDataSchema.safeParse(event.data).data;
    if (opened?.kind != null && silentKinds.has(opened.kind)) {
      return;
    }
    if (workspaceId === undefined) {
      DBOS.logger.error(
        `Not pushing a ${event.type} event that names no workspace`,
      );
      return;
    }

    const asks =
      opened === undefined ? [] : PermissionNotifications.asksOf(opened);
    const base = {
      userId,
      workspaceId,
      itemId: opened?.id ?? null,
    };

    const itemPush =
      opened === undefined || PermissionNotifications.askOf(opened) === null;
    await Promise.all([
      ...(itemPush
        ? [
            this.deliver({
              type: event.type,
              delivery: {
                ...base,
                notification: NeedsYouNotifications.from({
                  data: event.data,
                  webOrigin: this.webOrigin,
                  workspaceId,
                }),
              },
            }),
          ]
        : []),
      ...asks.map((ask) =>
        this.deliver({
          type: event.type,
          delivery: {
            ...base,
            questionId: ask.questionId,
            notification: NeedsYouNotifications.from({
              data: event.data,
              webOrigin: this.webOrigin,
              workspaceId,
              ask,
            }),
          },
        }),
      ),
    ]);
  }

  private async clearResolved(props: {
    userId: string;
    data: LiveEvent['data'];
  }): Promise<void> {
    const resolved = needsYouResolvedDataSchema.safeParse(props.data).data;
    if (resolved?.id == null) {
      return;
    }
    if (resolved.kind != null && silentKinds.has(resolved.kind)) {
      return;
    }
    await this.clear({
      type: 'needs-you.resolved',
      userId: props.userId,
      collapseIds: [resolved.id],
      key: resolved.id,
    });
  }

  private async clearClosed(props: {
    userId: string;
    data: LiveEvent['data'];
  }): Promise<void> {
    const closed = questionClosedDataSchema.safeParse(props.data).data;
    if (closed?.questionId == null) {
      return;
    }
    await this.clear({
      type: 'question.closed',
      userId: props.userId,
      collapseIds: [closed.questionId],
      key: `question:${closed.questionId}`,
    });
  }

  private async clear(props: {
    type: string;
    userId: string;
    collapseIds: string[];
    key: string;
  }): Promise<void> {
    try {
      await this.workflows.clear({
        userId: props.userId,
        collapseIds: props.collapseIds,
        key: props.key,
      });
    } catch (error) {
      DBOS.logger.error(
        `Queueing a push clear for ${props.type} failed: ${
          error instanceof Error ? error.message : 'non-error thrown'
        }`,
      );
    }
  }

  private async deliver(props: {
    type: string;
    delivery: Parameters<PushDeliveryWorkflows['deliver']>[0];
  }): Promise<void> {
    try {
      await this.workflows.deliver(props.delivery);
    } catch (error) {
      DBOS.logger.error(
        `Queueing a push for ${props.type} failed: ${
          error instanceof Error ? error.message : 'non-error thrown'
        }`,
      );
    }
  }
}
