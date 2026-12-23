<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onMount } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import AgentPanel from '#lib/agent-profiles-ui/AgentPanel.svelte';
  import AgentTokenRow from '#lib/agent-profiles-ui/AgentTokenRow.svelte';
  import type { TokenChoice } from '#lib/agent-profiles/agent-profile-view.ts';
  import { ClaudeTokensLiveEvents } from '#lib/agent-profiles/claude-tokens-live-events.ts';
  import { PendingSaveSvelte } from '#lib/agent-profiles/pending-save.svelte.ts';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { LiveFeedRefresh } from '#lib/live/live-feed-refresh.ts';

  let {
    tokens,
    timeZone,
    message,
  }: {
    /** `null` when Mission Control couldn't list the owner's Claude tokens. */
    tokens: TokenChoice[] | null;
    timeZone: string;
    message: string | null;
  } = $props();

  const saving = new PendingSaveSvelte();
  const liveEvents = getLiveEventStream();

  /** The moment readings are judged against, so a window that resets empties its meter. */
  let now = $state(new Date());

  $effect(() => {
    void tokens;
    now = new Date();
  });

  onMount(() =>
    new ClockRefresh({
      refresh: () => {
        now = new Date();
      },
    }).start(),
  );

  $effect(() =>
    new LiveFeedRefresh({
      stream: liveEvents,
      definitions: [ClaudeTokensLiveEvents.UPDATED],
      refresh: () => invalidateAll(),
    }).start(),
  );
</script>

<AgentPanel label="Claude tokens" title="Claude tokens">
  {#if tokens === null}
    <p class="muted">Mission Control didn’t send your Claude tokens.</p>
  {:else if tokens.length === 0}
    <p class="muted">No tokens</p>
  {:else}
    <ul>
      {#each tokens as token (token.id)}
        <AgentTokenRow
          {token}
          {now}
          {timeZone}
          busy={saving.busy}
          submit={saving.submit}
        />
      {/each}
    </ul>
  {/if}
  {#if message !== null}
    <p class="auth-error" role="alert">{message}</p>
  {/if}
</AgentPanel>

<style>
  ul {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  ul :global(li + li) {
    border-top: var(--border-hairline) solid var(--line);
  }

  .muted {
    color: var(--ink-muted);
  }
</style>
