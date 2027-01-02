<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import type { MissionChat } from '#lib/api/objective-missions/objective-mission-contracts.ts';
  import { ObjectivePageRefresh } from '#lib/objectives/detail/objective-page-refresh.ts';
  import { MissionChatState } from '#lib/objectives/mission/chat/mission-chat-state.ts';
  import type { MissionStartOffer } from '#lib/objectives/mission-start/mission-start-offers.ts';
  import { ObjectiveTabs } from '#lib/objectives/tabs/objective-tabs.ts';
  import MissionStopConfirm from '#lib/objectives-ui/mission-chat/MissionStopConfirm.svelte';
  import MissionStartSheet from '#lib/objectives-ui/mission-start/MissionStartSheet.svelte';
  import SolidIcon from '#lib/shell/SolidIcon.svelte';

  /** The mission controls in the page header: Start mission, or the running mission's own. */
  let {
    offer,
    chat,
    timeZone,
    workspaceId,
    sheetMessage = null,
    controlMessage = null,
  }: {
    /** `null` when a mission can't be started here. */
    offer: MissionStartOffer | null;
    chat: MissionChat | null;
    timeZone: string | undefined;
    /** The workspace the person is acting in, which a repository choice is remembered for. */
    workspaceId: string | null;
    /** Why Mission Control didn't start the mission or the preparation chat. */
    sheetMessage?: string | null;
    /** Why Mission Control didn't take the mission chat's pause, resume or stop. */
    controlMessage?: string | null;
  } = $props();

  let view = $derived(chat === null ? null : new MissionChatState({ chat }));
  let controls = $derived(
    view !== null && (view.canPause || view.canResume || view.canStop)
      ? view
      : null,
  );
</script>

{#if offer !== null || controls !== null || controlMessage !== null}
  <div class="controls" data-part="objective-actions">
    <div class="row">
      {#if offer !== null}
        {#key offer.objectiveId}
          <MissionStartSheet
            {offer}
            {timeZone}
            {workspaceId}
            message={sheetMessage}
          />
        {/key}
      {/if}
      {#if controls !== null}
        {#if controls.canPause}
          <form
            method="POST"
            action={ObjectiveTabs.action({
              url: page.url,
              name: 'pauseMission',
            })}
            use:enhance={ObjectivePageRefresh.submitted}
          >
            <input type="hidden" name="taskId" value={controls.taskId} />
            <button
              type="submit"
              class="auth-button quiet small"
              aria-label="Pause"
            >
              <SolidIcon name="pause" />
              <span class="label">Pause</span>
            </button>
          </form>
        {/if}
        {#if controls.canResume}
          <form
            method="POST"
            action={ObjectiveTabs.action({
              url: page.url,
              name: 'resumeMission',
            })}
            use:enhance={ObjectivePageRefresh.submitted}
          >
            <input type="hidden" name="taskId" value={controls.taskId} />
            <button
              type="submit"
              class="auth-button quiet small"
              aria-label="Resume"
            >
              <SolidIcon name="resume" />
              <span class="label">Resume</span>
            </button>
          </form>
        {/if}
        {#if controls.canStop}
          <MissionStopConfirm
            label="Stop"
            confirmLabel="Stop mission"
            taskId={controls.taskId}
            coveredBy={chat?.coveredBy ?? null}
            inHeader
          />
        {/if}
      {/if}
    </div>
    {#if controlMessage !== null}
      <p class="refusal auth-error" role="alert">{controlMessage}</p>
    {/if}
  </div>
{/if}

<style>
  .controls {
    display: grid;
    justify-items: end;
    gap: var(--space-2);
    min-width: 0;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
  }

  button {
    min-width: var(--touch-target);
  }

  .refusal {
    margin: 0;
    font-size: var(--font-size-xs);
  }

  @media (width < 40rem) {
    .label {
      display: none;
    }
  }
</style>
