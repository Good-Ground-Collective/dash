<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import { z } from 'zod';
  import type { Objectives } from '#lib/api/objectives-contracts.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { ObjectivePageRefresh } from '#lib/objectives/detail/objective-page-refresh.ts';
  import { ObjectivesLiveEvents } from '#lib/objectives/objectives-live-events.ts';
  import {
    type ObjectiveSyncAnswer,
    objectiveSyncAnswerSchema,
  } from '#lib/objectives/sync/objective-sync-answer.ts';
  import { ObjectiveSyncButtonState } from '#lib/objectives/sync/objective-sync-button-state.ts';
  import { ObjectiveSyncWording } from '#lib/objectives/sync/objective-sync-wording.ts';
  import { ObjectiveTabs } from '#lib/objectives/tabs/objective-tabs.ts';
  import SolidIcon from '#lib/objectives-ui/SolidIcon.svelte';

  /** When the objective last synced, and Sync now. */
  let {
    objectiveId,
    connection,
    answer = null,
  }: {
    objectiveId: string;
    connection: Objectives['connections'][number];
    /** The action's answer to a post made without JavaScript. */
    answer?: ObjectiveSyncAnswer | null;
  } = $props();

  const replySchema = z.object({ objectiveSync: objectiveSyncAnswerSchema });
  const liveEvents = getLiveEventStream();

  const initialState = (): ObjectiveSyncButtonState => {
    const idle = new ObjectiveSyncButtonState({ askedOn: objectiveId });
    return answer === null ? idle : idle.answered(answer, new Date());
  };

  let now = $state(new Date());
  let sync = $state.raw(initialState());
  let scripted = $state(false);
  const view = $derived(
    sync.view({
      now,
      lastSyncedAt: connection.lastSyncedAt,
      lastError: connection.lastError,
      objectiveId,
    }),
  );

  function move(next: (at: Date) => ObjectiveSyncButtonState): void {
    now = new Date();
    sync = next(now);
  }

  $effect(() => {
    scripted = true;
    const tick = setInterval(() => {
      now = new Date();
    }, 1000);
    return () => {
      clearInterval(tick);
    };
  });

  $effect(() =>
    liveEvents.subscribe({
      definition: ObjectivesLiveEvents.SYNC_FINISHED,
      onEvent: (event) => {
        if (event.connectionId !== connection.id) return;
        move(() => sync.finished(event));
      },
    }),
  );

  $effect(() => {
    const { waitingUntil } = sync;
    if (waitingUntil === null) return;
    const timer = setTimeout(() => {
      move(() => sync.timedOut());
      void ObjectivePageRefresh.reload();
    }, waitingUntil.getTime() - Date.now());
    return () => {
      clearTimeout(timer);
    };
  });
</script>

<div class="sync" data-part="objective-sync">
  <span class="synced" aria-live="polite">{view.synced}</span>
  <form
    method="POST"
    action={ObjectiveTabs.action({ url: page.url, name: 'syncNow' })}
    use:enhance={() => {
      move((at) => sync.pressed({ now: at, objectiveId }));
      return async ({ result, update }) => {
        if (result.type === 'redirect') {
          await update();
          return;
        }
        const reply = replySchema.safeParse(
          result.type === 'error' ? null : result.data,
        );
        move((at) =>
          sync.answered(
            reply.success
              ? reply.data.objectiveSync
              : {
                  message: ObjectiveSyncWording.REFUSED,
                  retryAfterSeconds: null,
                },
            at,
          ),
        );
      };
    }}
  >
    <button
      type="submit"
      class="auth-button quiet small"
      disabled={scripted && view.disabled}
    >
      <SolidIcon name="syncNow" />
      {view.button}
    </button>
  </form>
  {#if view.notice !== null}
    {@const tone = view.notice.tone === 'held' ? 'auth-notice' : 'auth-error'}
    {#if view.notice.source === 'press'}
      <p class={['message', tone]} role="alert">{view.notice.text}</p>
    {:else if view.notice.source === 'stored'}
      <p class={['message', tone]} role="note">{view.notice.text}</p>
    {:else}
      <p class={['message', tone]}>
        <span role="timer">{view.notice.text}</span>
        <span class="visually-hidden" role="alert">
          {ObjectiveSyncWording.COOLING}
        </span>
      </p>
    {/if}
  {/if}
</div>

<style>
  .sync {
    display: contents;
  }

  .synced {
    min-width: 0;
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  form {
    flex: none;
  }

  button {
    white-space: nowrap;
  }

  .message {
    order: 1;
    flex: 1 1 100%;
    width: 0;
    min-width: 100%;
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    font-size: var(--font-size-xs);
    overflow-wrap: anywhere;
  }

  @media (width < 40rem) {
    .synced {
      flex: 1 1 0;
      font-size: var(--font-size-xs);
    }
  }
</style>
