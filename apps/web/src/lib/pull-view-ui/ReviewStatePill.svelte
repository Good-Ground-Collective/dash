<script lang="ts">
  import type { ConversationEntry } from '#lib/pull-view/pull-view-types.ts';

  let { label, tone }: { label: string; tone: ConversationEntry['tone'] } =
    $props();
</script>

<span class="pill" data-tone={tone}>{label}</span>

<style>
  .pill {
    padding: 2px var(--space-2);
    border-radius: var(--radius-pill);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
    background: var(--faint);
    color: var(--ink-muted);
  }

  .pill[data-tone='ok'] {
    background: var(--ok-surface);
    color: var(--ok);
  }

  .pill[data-tone='warn'] {
    background: var(--warn-surface);
    color: var(--warn);
  }
</style>
