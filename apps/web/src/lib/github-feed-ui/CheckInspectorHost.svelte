<script lang="ts">
  import { afterNavigate } from '$app/navigation';
  import type { ShellCheckInspectorSvelte } from '#lib/github-feed/check-modal/shell-check-inspector.svelte.ts';
  import CiSlideOut from '#lib/github-feed-ui/CiSlideOut.svelte';
  import FailingCheckModal from '#lib/github-feed-ui/FailingCheckModal.svelte';

  let { inspector }: { inspector: ShellCheckInspectorSvelte } = $props();

  afterNavigate(() => inspector.closeAll());

  let panel = $derived(inspector.panel);
  let checks = $derived(inspector.checks);
</script>

{#if panel !== null}
  <CiSlideOut
    {panel}
    onClose={() => inspector.closePanel()}
    onOpenChecks={(set, trigger) => inspector.openChecks(set, trigger)}
  />
{/if}

{#if checks !== null}
  <FailingCheckModal
    {checks}
    onClose={() => inspector.closeChecks()}
    onShowRepository={() => inspector.showRepositoryChecks()}
  />
{/if}
