<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpBenches } from '#lib/api/benches/http-benches.ts';
  import { LiveBenches } from '#lib/benches/live-benches.ts';
  import BenchContainersRow from '#lib/benches-ui/BenchContainersRow.svelte';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';

  /** The Containers row of a bench just approved, followed until this leaves the page. */
  let { benchId }: { benchId: string } = $props();

  const feed = new LiveBenches({
    initial: [],
    loaded: false,
    stream: getLiveEventStream(),
    reads: HttpBenches.inBrowser({ baseUrl: API_BASE_URL }),
    benchId: untrack(() => benchId),
  });
  const sandbox = $derived(feed.benches[0]?.state.info?.tasks?.sandbox);

  onMount(() => feed.start());
</script>

{#if sandbox !== undefined}
  <dl>
    <BenchContainersRow {sandbox} />
  </dl>
{/if}

<style>
  dl {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    margin: 0;
  }
</style>
