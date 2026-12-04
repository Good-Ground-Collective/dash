<script lang="ts">
  import { getAwayPreference } from '#lib/presence/away-preference.ts';
  import { AwayWording } from '#lib/presence/away-wording.ts';

  const preference = getAwayPreference();
</script>

{#if preference.away}
  <span class="away-pill" role="status">
    <span class="dot" aria-hidden="true"></span>
    {AwayWording.PILL}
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
</style>
