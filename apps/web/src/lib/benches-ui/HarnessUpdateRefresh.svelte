<script lang="ts">
  import { untrack } from 'svelte';
  import { invalidateAll } from '$app/navigation';

  let {
    unfinished,
    installedVersions,
  }: {
    /** Whether an update is pending or running, so the page should look again soon. */
    unfinished: boolean;
    /** Changes when a bench reports a different harness version, which is when a running update has likely finished. */
    installedVersions: string;
  } = $props();

  let seen = untrack(() => installedVersions);

  $effect(() => {
    if (!unfinished) {
      return;
    }
    const timer = setInterval(() => void invalidateAll(), 5000);
    return () => clearInterval(timer);
  });

  $effect(() => {
    const current = installedVersions;
    if (current === seen) {
      return;
    }
    seen = current;
    if (untrack(() => unfinished)) {
      void invalidateAll();
    }
  });
</script>
