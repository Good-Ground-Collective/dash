<script lang="ts">
  import {
    type ShellIconName,
    shellIconPaths,
  } from '#lib/shell/shell-icon-paths.ts';

  let { name }: { name: ShellIconName } = $props();
</script>

<svg
  class="shell-icon"
  viewBox="0 0 24 24"
  fill="currentColor"
  aria-hidden="true"
>
  <path fill-rule="evenodd" d={shellIconPaths[name]} />
</svg>

<style>
  .shell-icon {
    display: none;
    flex: none;
    width: 1.25rem;
    height: 1.25rem;
  }

  @media (width >= 73rem) {
    .shell-icon {
      display: block;
    }
  }
</style>
