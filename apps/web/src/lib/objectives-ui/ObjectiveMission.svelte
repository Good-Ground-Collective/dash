<script lang="ts">
  import type { InitiativeObjective } from '#lib/api/objectives-contracts.ts';
  import type {
    MissionChat,
    ObjectiveMissionReport,
  } from '#lib/api/objective-missions/objective-mission-contracts.ts';
  import { getNeedsYouSelection } from '#lib/needs-you/selection/needs-you-selection-context.ts';
  import { MissionCoverWording } from '#lib/objectives/mission/covered/mission-cover-wording.ts';
  import { MissionChatState } from '#lib/objectives/mission/chat/mission-chat-state.ts';
  import { ObjectiveMission } from '#lib/objectives/mission/objective-mission.ts';
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';
  import HomeSection from '#lib/home-ui/HomeSection.svelte';
  import MissionChatRow from '#lib/objectives-ui/mission-chat/MissionChatRow.svelte';
  import MissionBuckets from '#lib/objectives-ui/MissionBuckets.svelte';
  import MissionEpicOrder from '#lib/objectives-ui/MissionEpicOrder.svelte';
  import MissionNextActions from '#lib/objectives-ui/MissionNextActions.svelte';
  import MissionPullTable from '#lib/objectives-ui/MissionPullTable.svelte';
  import MissionStopControl from '#lib/objectives-ui/MissionStopControl.svelte';
  import MissionUnlistedActions from '#lib/objectives-ui/MissionUnlistedActions.svelte';
  import MissionWaitingOnYou from '#lib/objectives-ui/MissionWaitingOnYou.svelte';
  import MissionWaves from '#lib/objectives-ui/MissionWaves.svelte';

  let {
    report,
    chat = null,
    initiative = null,
    epic = null,
    stopMessage = null,
  }: {
    /** `null` until the mission's first status snapshot arrives. */
    report: ObjectiveMissionReport | null;
    /** The mission started on this objective from Dash. */
    chat?: MissionChat | null;
    /** The initiative an initiative mission runs over, for its Epic order. */
    initiative?: InitiativeObjective | null;
    /** The epic the page shows, for its part of a covering initiative’s mission. */
    epic?: { id: string; url: string } | null;
    /** Why Mission Control didn't take the stop the person asked for. */
    stopMessage?: string | null;
  } = $props();

  const needsYou = getNeedsYouSelection();

  let mission = $derived(
    report === null
      ? null
      : new ObjectiveMission({ report, chat, initiative, epic }),
  );
  let chatView = $derived(
    chat === null ? null : new MissionChatState({ chat }),
  );
  let question = $derived(
    mission?.openQuestion(needsYou.current.questions) ?? null,
  );
  let now = $state(new Date());
  let health = $derived(mission?.health.stateAt(now) ?? null);

  $effect(() => {
    const timer = setInterval(() => {
      now = new Date();
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  });
</script>

<div
  class="mission"
  data-part="objective-mission"
  data-state={mission?.state}
  data-health={health?.status}
>
  <HomeSection id="mission-title" title="Mission" spread>
    {#snippet aside()}
      {#if health !== null}
        <span class="state">
          <AgentTonePill label={health.label} tone={health.tone} />
        </span>
      {/if}
      {#if mission !== null && !chatView?.open}
        <MissionStopControl {mission} message={stopMessage} />
      {/if}
    {/snippet}

    <div class="body">
      {#if chatView !== null}
        <MissionChatRow view={chatView} />
      {/if}

      {#if mission !== null && health !== null}
        <p class="who">
          {#if mission.coveredBy === null}
            <span class="epic">{mission.epic}</span>
          {:else}
            <span class="epic">
              {MissionCoverWording.PART_OF}
              <a href="/objectives/{encodeURIComponent(mission.coveredBy.id)}">
                {mission.coveredBy.title}
              </a>
            </span>
          {/if}
          <span class="session">
            {mission.harness} session
            <code>{mission.session}</code>
          </span>
          <time datetime={mission.receivedAt.toISOString()}>
            reported {health.reportedAgo}
          </time>
          {#if health.goAheadAgo !== null}
            <span class="go-ahead">go-ahead given {health.goAheadAgo}</span>
          {/if}
        </p>

        <MissionWaitingOnYou waiting={mission.waiting} {question} />

        {#if mission.epicOrder.length > 0 || mission.waves.length > 0}
          <div
            class="plan"
            class:ordered={mission.epicOrder.length > 0 &&
              mission.waves.length > 0}
          >
            {#if mission.epicOrder.length > 0}
              <section class="part" aria-labelledby="mission-epic-order">
                <h3 id="mission-epic-order">Epic order</h3>
                <MissionEpicOrder epics={mission.epicOrder} />
              </section>
            {/if}
            {#if mission.waves.length > 0}
              <section class="part" aria-labelledby="mission-waves">
                <h3 id="mission-waves">Waves</h3>
                <MissionWaves waves={mission.waves} />
              </section>
            {/if}
          </div>
        {/if}

        <MissionBuckets buckets={mission.buckets} />

        {#if mission.next.length > 0}
          <section class="part" aria-labelledby="mission-next">
            <h3 id="mission-next">Next, on its own</h3>
            <MissionNextActions next={mission.next} />
          </section>
        {/if}

        {#if mission.unlisted.length > 0}
          <section class="part" aria-labelledby="mission-unlisted">
            <h3 id="mission-unlisted">Other actions</h3>
            <MissionUnlistedActions items={mission.unlisted} />
          </section>
        {/if}

        {#if mission.pulls.length > 0}
          <section class="part" aria-labelledby="mission-pulls">
            <h3 id="mission-pulls">Pull requests and the merge policy</h3>
            <MissionPullTable pulls={mission.pulls} />
          </section>
        {/if}
      {/if}
    </div>
  </HomeSection>
</div>

<style>
  .mission {
    min-width: 0;
  }

  .state {
    margin-left: auto;
  }

  .body {
    display: grid;
    gap: var(--space-4);
    min-width: 0;
    padding: var(--space-4) var(--density-row-inline);
  }

  .who {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
    overflow-wrap: anywhere;
  }

  .epic {
    color: var(--ink);
    font-weight: var(--font-weight-medium);
  }

  .epic a {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    color: inherit;
  }

  .session code {
    font-family: var(--font-mono);
  }

  .part {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
  }

  .plan {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    gap: var(--space-4);
    min-width: 0;
  }

  .plan.ordered {
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  }

  @media (width < 40rem) {
    .plan.ordered {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  h3 {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
  }
</style>
