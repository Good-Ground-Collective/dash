<script lang="ts">
  import { BenchOverviewView } from '#lib/benches/bench-overview-view.ts';
  import type { BenchOverview } from '#lib/benches/bench-overview.ts';
  import BenchPresencePill from '#lib/benches-ui/BenchPresencePill.svelte';
  import GaugeBar from '#lib/benches-ui/GaugeBar.svelte';
  import ToolingMarkPill from '#lib/benches-ui/ToolingMarkPill.svelte';
  import { RelativeTime } from '#lib/github-feed/relative-time.ts';

  let {
    overview,
    now,
    behind = false,
  }: {
    overview: BenchOverview;
    now: Date;
    /** Whether the bench's daemon or a plugin is behind its latest release. */
    behind?: boolean;
  } = $props();

  const view = $derived(new BenchOverviewView({ overview, now }));
  const state = $derived(overview.state);
  const titleId = $derived(`bench-${state.benchId}-card`);
</script>

<article
  class="card"
  aria-labelledby={titleId}
  data-bench={state.benchId}
  data-hue={state.hue}
>
  <header>
    <h2 id={titleId}>
      <span class="dot" aria-hidden="true"></span>
      <a href={`/benches/${encodeURIComponent(state.benchId)}`}>{state.name}</a>
    </h2>
    <span class="marks">
      {#if behind}<ToolingMarkPill mark="behind" />{/if}
      <BenchPresencePill kind={view.presence} />
    </span>
  </header>

  <p class="muted">
    {view.operatingSystem ?? 'Operating system not reported yet'}
    · {state.lastReportedAt === null
      ? 'never reported'
      : `reported ${RelativeTime.since(new Date(state.lastReportedAt), now)}`}
  </p>

  <div class="gauges">
    <GaugeBar name="CPU" gauge={view.cpu} />
    <GaugeBar name="Memory" gauge={view.memory} />
    <GaugeBar name="Disk" gauge={view.disk} />
  </div>

  <div class="running">
    <h3>Running now</h3>
    {#if view.running.length === 0}
      <p class="muted">No watched process is running.</p>
    {:else}
      <ul aria-label={`Running on ${state.name}`}>
        {#each view.running as process (process.name)}
          <li>
            <code>{process.name}</code>
            {#if process.instances > 1}<span class="count">
                ×{process.instances}
              </span>{/if}
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</article>

<style>
  .card {
    display: grid;
    align-content: start;
    gap: var(--space-4);
    min-width: 0;
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .card[data-hue='amber'] {
    --bench-hue: var(--char-amber-fg);
  }

  .card[data-hue='blue'] {
    --bench-hue: var(--char-blue-fg);
  }

  .card[data-hue='green'] {
    --bench-hue: var(--char-green-fg);
  }

  .card[data-hue='neutral'] {
    --bench-hue: var(--char-neutral-fg);
  }

  .card[data-hue='orange'] {
    --bench-hue: var(--char-orange-fg);
  }

  .card[data-hue='rose'] {
    --bench-hue: var(--char-rose-fg);
  }

  .card[data-hue='teal'] {
    --bench-hue: var(--char-teal-fg);
  }

  .card[data-hue='violet'] {
    --bench-hue: var(--char-violet-fg);
  }

  .dot {
    display: inline-block;
    width: var(--space-2);
    height: var(--space-2);
    margin-right: var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--bench-hue, var(--line));
  }

  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-3);
  }

  .marks {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-tight);
    min-width: 0;
    overflow-wrap: anywhere;
  }

  h2 a {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    color: var(--ink);
  }

  h3 {
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .muted {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .gauges {
    display: grid;
    gap: var(--space-3);
  }

  .running {
    display: grid;
    gap: var(--space-2);
  }

  ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--ok-surface);
    color: var(--ok);
    font-size: var(--font-size-sm);
  }

  .count {
    margin-left: var(--space-1);
    font-family: var(--font-mono);
  }
</style>
