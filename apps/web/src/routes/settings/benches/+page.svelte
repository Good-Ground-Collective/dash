<script lang="ts">
  import BenchSettingsPanel from '#lib/benches-ui/BenchSettingsPanel.svelte';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const message = $derived(form?.benches.message ?? null);
  const messageBench = $derived(form?.benches.benchId ?? null);
</script>

<SettingsPageTitle title="Benches" />

<p class="intro">
  Each bench’s daemon pulls its list of processes to watch and its sampling
  interval from here, so a change takes effect within a minute without touching
  the bench. A bench starts from the defaults for its operating system, and only
  what you change is kept. A bench you approved for updates when you paired it
  can also update its agent harnesses from here.
</p>

{#if data.benches.status !== 'loaded'}
  <section class="panel" aria-label="Benches">
    <p class="muted">
      Mission Control didn’t send your benches. Reload to try again.
    </p>
  </section>
{:else if data.benches.benches.length === 0}
  <section class="panel" aria-label="Benches">
    <p class="muted">
      You have no benches yet. Create a bench under
      <a href="/settings/service-accounts">Service accounts</a>, and it appears
      here.
    </p>
  </section>
{:else}
  {#each data.benches.benches as bench (bench.benchId)}
    <BenchSettingsPanel
      {bench}
      harnesses={data.benches.harnessUpdates[bench.benchId] ?? null}
      message={messageBench === bench.benchId ? message : null}
    />
  {/each}
{/if}

<style>
  .intro,
  .muted {
    color: var(--ink-muted);
  }

  .panel {
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }
</style>
