<script lang="ts">
  import type { OutdatedSessionRow } from '#lib/benches/tooling/bench-tooling-view.ts';
  import { RelativeTime } from '#lib/github-feed/relative-time.ts';

  let {
    benchName,
    sessions,
    now,
  }: {
    benchName: string;
    sessions: OutdatedSessionRow[];
    now: Date;
  } = $props();
</script>

<p class="lead">
  These sessions started before dash-heartbeats was last updated on this bench
  and still run the old hooks. Dash never reloads or restarts a session.
</p>
<ul
  class="sessions"
  aria-label={`Sessions on ${benchName} running an older plugin`}
>
  {#each sessions as session (session.key)}
    <li data-session={session.key}>
      <span class="name">{session.name}</span>
      {#if session.workingIn !== null}
        <code class="working-in">{session.workingIn}</code>
      {/if}
      <span class="versions">
        Running <code>{session.runningVersion}</code>, installed
        <code>{session.installedVersion}</code>
      </span>
      <span class="heard">
        heard {RelativeTime.since(session.heardAt, now)}
      </span>
      <span class="hint">
        Type /reload-plugins in the session, or restart it
      </span>
    </li>
  {/each}
</ul>

<style>
  .lead {
    padding: var(--density-row-block) var(--density-row-inline);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .sessions {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) var(--space-4);
    padding: var(--density-row-block) var(--density-row-inline);
    border-top: var(--border-hairline) solid var(--line);
  }

  .name {
    flex: 1 1 8rem;
    font-weight: var(--font-weight-medium);
    overflow-wrap: anywhere;
  }

  .working-in {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .versions,
  .heard {
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .hint {
    flex-basis: 100%;
    font-size: var(--font-size-sm);
    color: var(--warn);
  }
</style>
