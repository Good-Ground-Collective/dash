<script lang="ts">
  import {
    type ChatIconName,
    chatIconPaths,
  } from '#lib/tasks/chat/stream/chat-icon-paths.ts';

  let { name }: { name: ChatIconName } = $props();
</script>

<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
  <path fill-rule="evenodd" d={chatIconPaths[name]} />
</svg>

<style>
  svg {
    flex: none;
    width: 1rem;
    height: 1rem;
  }
</style>
