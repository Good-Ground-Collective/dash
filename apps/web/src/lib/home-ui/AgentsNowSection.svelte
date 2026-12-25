<script lang="ts">
  import { AgentSessionActivity } from '#lib/agents/agent-session-activity.ts';
  import { AgentSessionLink } from '#lib/agents/agent-session-link.ts';
  import { AgentSpriteState } from '#lib/agents/agent-sprite-state.ts';
  import { AgentWording } from '#lib/agents/agent-wording.ts';
  import { AgentsNow } from '#lib/home/agents-now.ts';
  import type { AgentSessionFeed } from '#lib/agents/live-agent-sessions.ts';
  import { onMount } from 'svelte';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import AgentStatePills from '#lib/agents-ui/AgentStatePills.svelte';
  import HomeSection from '#lib/home-ui/HomeSection.svelte';
  import AgentSprite from '#lib/sprites-ui/AgentSprite.svelte';

  let {
    feed,
    noActiveWorkspace,
  }: {
    feed: AgentSessionFeed;
    /** Whether the sessions are missing because the person is acting in no workspace. */
    noActiveWorkspace: boolean;
  } = $props();

  let list = $derived(AgentsNow.of(feed.sessions.list));
  let now = $state(new Date());

  onMount(() =>
    new ClockRefresh({
      refresh: () => {
        now = new Date();
      },
    }).start(),
  );
</script>

<HomeSection id="agents-title" title="Agents now">
  {#snippet aside()}
    <a class="link" href={AgentSessionLink.PATH}>See all</a>
  {/snippet}
  {#if !feed.loaded}
    <p class="note" role="status">
      {noActiveWorkspace
        ? 'No active workspace.'
        : 'Agent sessions didn’t load.'}
      <a class="link" href={AgentSessionLink.PATH}>Open Agents</a>
    </p>
  {:else if list.sessions.length === 0}
    <p class="note">
      No agents are active.
      <a class="link" href={AgentSessionLink.PATH}>Open Agents</a>
    </p>
  {:else}
    <ul class="sessions">
      {#each list.sessions as session (AgentSessionActivity.key(session))}
        <li data-session-key={AgentSessionActivity.key(session)}>
          <a
            class="row"
            href={AgentSessionLink.href({
              reportedBy: session.reportedBy,
              sessionId: session.sessionId,
            })}
          >
            <AgentSprite
              name={session.reporterName}
              harness={session.harness}
              hue={session.hue}
              state={AgentSpriteState.ofSession(session)}
            />
            <span class="identity">
              <span class="name">{session.reporterName}</span>
              <span class="kind">
                {AgentWording.harnessLabel(session.harness)}
              </span>
              <span class="detail">
                {AgentsNow.detail({ session, now })}
              </span>
            </span>
            <AgentStatePills
              status={AgentSessionActivity.status(session)}
              liveness={AgentSessionActivity.liveness(session)}
            />
          </a>
        </li>
      {/each}
    </ul>
    {#if list.hidden > 0}
      <p class="more">
        <a class="link" href={AgentSessionLink.PATH}>
          See all, {list.hidden} more
        </a>
      </p>
    {/if}
  {/if}
</HomeSection>

<style>
  .sessions {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li + li {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    gap: var(--space-3);
    align-items: center;
    min-height: var(--touch-target);
    padding: var(--density-row-block) var(--density-row-inline);
    color: inherit;
    text-decoration: none;
  }

  .row:hover {
    background: var(--faint);
  }

  .identity {
    display: grid;
    min-width: 0;
  }

  .name {
    overflow-wrap: anywhere;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    color: var(--ink);
  }

  .kind,
  .detail {
    overflow-wrap: anywhere;
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .note,
  .more {
    padding: var(--density-row-block) var(--density-row-inline);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .more {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .link {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
  }
</style>
