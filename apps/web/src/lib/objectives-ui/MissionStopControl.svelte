<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import { MissionWording } from '#lib/objectives/mission/mission-wording.ts';
  import type { ObjectiveMission } from '#lib/objectives/mission/objective-mission.ts';

  let {
    mission,
    message = null,
  }: {
    mission: ObjectiveMission;
    /** Why Mission Control didn't take the stop the person asked for. */
    message?: string | null;
  } = $props();

  let now = $state(new Date());
  const stop = $derived(mission.stopRequest.stateAt(now));
  const canStop = $derived(mission.stopRequest.canAskAt(now));

  $effect(() => {
    const { expiresAt: stopExpiresAt } = mission.stopRequest;
    if (stopExpiresAt === null) return;
    const wait = stopExpiresAt.getTime() - Date.now();
    if (wait <= 0) {
      now = new Date();
      return;
    }
    const timer = setTimeout(() => {
      now = new Date();
    }, wait);
    return () => {
      clearTimeout(timer);
    };
  });

  let confirmation = $state<HTMLDetailsElement>();
  let scripted = $state(false);

  $effect(() => {
    scripted = true;
  });

  function cancel(): void {
    if (confirmation !== undefined) confirmation.open = false;
  }
</script>

<div class="stop" data-part="mission-stop">
  {#if canStop}
    <details bind:this={confirmation}>
      <summary class="auth-button quiet small">
        {MissionWording.stopLabel('none')}
      </summary>
      <form class="confirm" method="POST" action="?/stopMission" use:enhance>
        <p class="explain">
          The orchestrator is asked to stop after its current step. Open pull
          requests are left as they are.
        </p>
        <div class="choices">
          <button type="submit" class="auth-button quiet small">
            Ask it to stop
          </button>
          {#if scripted}
            <button
              type="button"
              class="auth-button quiet small"
              onclick={cancel}
            >
              Cancel
            </button>
          {/if}
        </div>
      </form>
    </details>
  {:else if stop !== 'none'}
    <span class="status" role="status">{MissionWording.stopLabel(stop)}</span>
  {/if}
  {#if canStop && stop === 'expired'}
    <span class="status" role="status">{MissionWording.stopLabel(stop)}</span>
  {/if}

  {#if message !== null}
    <p class="refusal auth-error" role="alert">{message}</p>
  {/if}
</div>

<style>
  .stop,
  details {
    display: contents;
  }

  summary {
    list-style: none;
  }

  summary::-webkit-details-marker {
    display: none;
  }

  .confirm {
    display: grid;
    flex: 1 1 100%;
    gap: var(--space-2);
    min-width: 0;
    padding: var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    text-align: left;
  }

  .explain {
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .status {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .refusal {
    flex: 1 1 100%;
    margin: 0;
    font-size: var(--font-size-xs);
    text-align: left;
  }
</style>
