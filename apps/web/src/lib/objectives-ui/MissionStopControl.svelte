<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { MissionWording } from '#lib/objectives/mission/mission-wording.ts';
  import type { ObjectiveMission } from '#lib/objectives/mission/objective-mission.ts';
  import MissionStopConfirm from '#lib/objectives-ui/mission-chat/MissionStopConfirm.svelte';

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
</script>

<div class="stop" data-part="mission-stop">
  {#if canStop}
    <MissionStopConfirm
      label={MissionWording.stopLabel('none')}
      confirmLabel="Ask it to stop"
      coveredBy={mission.coveredBy}
    />
  {/if}
  {#if stop !== 'none'}
    <span class="status" role="status">{MissionWording.stopLabel(stop)}</span>
  {/if}

  {#if message !== null}
    <p class="refusal auth-error" role="alert">{message}</p>
  {/if}
</div>

<style>
  .stop {
    display: contents;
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
