<script lang="ts">
  import { getAwayPreference } from '#lib/presence/away-preference.ts';
  import { AwayWording } from '#lib/presence/away-wording.ts';

  let { compact }: { compact: boolean } = $props();

  const preference = getAwayPreference();
</script>

{#if preference.away}
  <span class="away-pill" class:compact role="status">
    <span class="dot" aria-hidden="true"></span>
    <span class="word">{AwayWording.PILL}</span>
  </span>
{/if}

<style>
  .away-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    min-height: 2rem;
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--away-edge);
    border-radius: var(--radius-pill);
    background: var(--away-bg);
    color: var(--away-ink);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    white-space: nowrap;
  }

  .dot {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: var(--radius-pill);
    background: currentcolor;
  }

  /** Beside a collapsed sidebar's icons the pill is a dot at the bottom right of the account picture, clear of its clicks. */
  @media (width >= 73rem) {
    .away-pill.compact {
      position: absolute;
      bottom: 0;
      left: calc(var(--touch-target) - 0.875rem);
      z-index: 1;
      width: 0.75rem;
      height: 0.75rem;
      min-height: 0;
      padding: 0;
      border: 2px solid var(--surface);
      background: var(--away-ink);
      pointer-events: none;
    }

    .compact .dot {
      display: none;
    }

    /** The word the dot has no room for, still read by screen readers. */
    .compact .word {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  }
</style>
