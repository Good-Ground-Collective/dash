<script lang="ts">
  import {
    type ShellIconName,
    shellIconPaths,
  } from '#lib/shell/shell-icon-paths.ts';

  /** One of Dash's solid icons at every width, where the shell's own hides on a narrow screen. */
  let { name }: { name: ShellIconName } = $props();
</script>

<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
  <path fill-rule="evenodd" d={shellIconPaths[name]} />
</svg>

<style>
  svg {
    flex: none;
    width: 1rem;
    height: 1rem;
  }
</style>
