<script lang="ts">
  let { on }: { on: boolean } = $props();
</script>

<span class="track" class:on aria-hidden="true">
  <span class="thumb"></span>
</span>

<style>
  .track {
    flex: none;
    display: inline-flex;
    align-items: center;
    width: 3rem;
    height: 1.75rem;
    padding: 0.125rem;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-pill);
    background: var(--surface);
  }

  .thumb {
    width: 1.25rem;
    height: 1.25rem;
    border-radius: var(--radius-pill);
    background: var(--ink-muted);
    transition: transform 120ms ease;
  }

  .on {
    background: var(--ink);
  }

  .on .thumb {
    background: var(--bg);
    transform: translateX(1.25rem);
  }

  @media (prefers-reduced-motion: reduce) {
    .thumb {
      transition: none;
    }
  }
</style>
