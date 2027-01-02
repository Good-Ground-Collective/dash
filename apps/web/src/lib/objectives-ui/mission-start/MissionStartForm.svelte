<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance, type SubmitFunction } from '$app/forms';
  import { API_BASE_URL } from '$app/env/public';
  import { page } from '$app/state';
  import { ObjectiveTabs } from '#lib/objectives/tabs/objective-tabs.ts';
  import MissionAgentPicker from '#lib/objectives-ui/mission-start/MissionAgentPicker.svelte';
  import MissionReadinessRow from '#lib/objectives-ui/mission-start/MissionReadinessRow.svelte';
  import MissionRunSettings from '#lib/objectives-ui/mission-start/MissionRunSettings.svelte';
  import LocalNetworkRow from '#lib/tasks-ui/LocalNetworkRow.svelte';
  import { HttpObjectiveMissionStarts } from '#lib/api/objective-missions/http-objective-mission-starts.ts';
  import { HttpObjectiveSync } from '#lib/api/objective-sync/http-objective-sync.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { LiveFeedRefresh } from '#lib/live/live-feed-refresh.ts';
  import { MissionStartDraftSvelte } from '#lib/objectives/mission-start/mission-start-draft.svelte.ts';
  import type { MissionStartOffer } from '#lib/objectives/mission-start/mission-start-offers.ts';
  import { MissionStartWording } from '#lib/objectives/mission-start/mission-start-wording.ts';
  import { ObjectivesLiveEvents } from '#lib/objectives/objectives-live-events.ts';
  import { tick, untrack } from 'svelte';

  let {
    offer,
    timeZone,
    workspaceId,
    message,
    onCancel,
  }: {
    offer: MissionStartOffer;
    timeZone: string | undefined;
    workspaceId: string | null;
    message: string | null;
    onCancel: () => void;
  } = $props();

  const draft = untrack(
    () =>
      new MissionStartDraftSvelte({
        offer,
        starts: HttpObjectiveMissionStarts.inBrowser({ baseUrl: API_BASE_URL }),
        sync: HttpObjectiveSync.inBrowser({ baseUrl: API_BASE_URL }),
      }),
  );
  const liveEvents = getLiveEventStream();
  const readinessKey = $derived(draft.readinessKey);
  /** One flag for both forms, so that one press can't both prepare and start. */
  let sending = $state(false);
  const prepareFormId = 'mission-prepare';
  /** A refusal left over from an earlier opening of the sheet is not this form's to show. */
  let tried = $state(false);
  let body = $state<HTMLDivElement>();

  $effect(() => {
    if (readinessKey !== null) untrack(() => void draft.check());
  });

  $effect(() =>
    new LiveFeedRefresh({
      stream: liveEvents,
      definitions: [ObjectivesLiveEvents.syncedFor(draft.offer.connectionId)],
      refresh: () => draft.checkUnlessTicketsReady(),
    }).start(),
  );

  const host = $derived({
    confirmed: draft.hostConfirmed,
    checking: draft.checking,
    confirm: (confirmed: boolean) => draft.confirmHost(confirmed),
  });

  const bench = $derived({
    benches: draft.offer.benches,
    picked: draft.benchId,
    pick: (benchId: string) => draft.pickBench(benchId),
  });

  /** The offer never changes, so picking leaves the picker's list as it was. */
  const repositoryNames = untrack(
    () => offer.repositories?.map(({ fullName }) => fullName) ?? null,
  );

  const repository = $derived.by(() => {
    const { suggested, repository: picked } = draft.repositoryChoice;
    if (suggested === null) return null;
    return {
      workspaceId,
      repositories: repositoryNames,
      suggested,
      picked,
      pick: (fullName: string) => draft.pickRepository(fullName),
    };
  });

  const preparation = $derived.by(() => {
    if (draft.preparation === null) return null;
    return { formId: prepareFormId, disabled: !draft.canPrepare || sending };
  });

  /**
   * A refusal can mean readiness has changed since it was asked, so it is asked again. A host
   * confirmation the new answer asks for may be out of sight, so it is brought into view.
   */
  const recheck = async (): Promise<void> => {
    if (!(await draft.check()) || !draft.requiresHost) return;
    await tick();
    body
      ?.querySelector('[data-check="host"]')
      ?.scrollIntoView({ block: 'nearest' });
  };

  const submitted: SubmitFunction = () => {
    sending = true;
    tried = true;
    return async ({ result, update }) => {
      await update({ reset: false });
      if (result.type === 'failure') void recheck();
      sending = false;
    };
  };
</script>

<form
  method="POST"
  action={ObjectiveTabs.action({ url: page.url, name: 'startMission' })}
  novalidate
  use:enhance={submitted}
>
  {#if draft.hostConfirmed}
    <input type="hidden" name="hostConfirmed" value="true" />
  {/if}

  <div class="body" bind:this={body}>
    <MissionAgentPicker {draft} />

    {#if draft.agentId !== ''}
      <section aria-labelledby="mission-readiness" aria-busy={draft.checking}>
        <h3 id="mission-readiness">Ready to start</h3>
        {#if draft.checkFailed}
          <p class="auth-error" role="alert">
            Mission Control didn’t answer the readiness check.
          </p>
          <button
            type="button"
            class="auth-button quiet small"
            onclick={() => void draft.check()}
          >
            Retry
          </button>
        {/if}
        <ul class:stale={draft.checking && draft.checks.length > 0}>
          {#each draft.rows as row (row.id)}
            <MissionReadinessRow
              {row}
              {timeZone}
              {host}
              {bench}
              {preparation}
              {repository}
              fix={MissionStartWording.fix({
                check: row.id,
                agentId: draft.agentId,
                trackerUrl: offer.trackerUrl,
                provider: offer.provider,
                benchUnassigned: draft.benchUnassigned,
              })}
            />
          {/each}
        </ul>
        {#if draft.checking && draft.checks.length === 0}
          <p class="checking" role="status">Checking…</p>
        {/if}
      </section>

      {#if draft.offersLocalNetwork}
        <LocalNetworkRow
          id="mission-local-network"
          on={draft.localNetwork}
          onchange={(on) => draft.chooseLocalNetwork(on)}
        />
      {/if}

      <MissionRunSettings {draft} />
    {/if}
  </div>

  <footer>
    {#if tried && message !== null}
      <p class="auth-error" role="alert">{message}</p>
    {/if}
    <div class="choices">
      <button type="button" class="auth-button quiet" onclick={onCancel}>
        Cancel
      </button>
      <button
        type="submit"
        class="auth-button start"
        disabled={!draft.canStart || sending}
      >
        {MissionStartWording.TRIGGER}
      </button>
    </div>
  </footer>
</form>

<form
  id={prepareFormId}
  method="POST"
  action={ObjectiveTabs.action({ url: page.url, name: 'prepareMission' })}
  hidden
  use:enhance={submitted}
>
  <input type="hidden" name="agentId" value={draft.agentId} />
  <input type="hidden" name="benchId" value={draft.benchId} />
  {#if draft.repositoryChoice.suggested !== null}
    <input
      type="hidden"
      name="repository"
      value={draft.repositoryChoice.repository}
    />
  {/if}
  {#if draft.localNetwork}
    <input type="hidden" name="network" value="local" />
  {/if}
</form>

<style>
  form:not([hidden]) {
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    min-height: 0;
  }

  .body {
    display: grid;
    align-content: start;
    gap: var(--space-5);
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-4) var(--space-5);
  }

  section {
    display: grid;
    gap: var(--space-2);
  }

  h3 {
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  ul {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  ul.stale {
    opacity: 0.6;
  }

  .checking {
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  footer {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-5);
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .choices {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
  }

  .start:disabled {
    cursor: not-allowed;
  }

  @media (width < 40rem) {
    .body,
    footer {
      padding-inline: var(--space-4);
    }
  }
</style>
