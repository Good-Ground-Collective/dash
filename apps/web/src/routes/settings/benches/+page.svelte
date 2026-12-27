<script lang="ts">
  import BenchSettingsPanel from '#lib/benches-ui/BenchSettingsPanel.svelte';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const message = $derived(form?.benches.message ?? null);
  const messageBench = $derived(form?.benches.benchId ?? null);
</script>

<SettingsPageTitle title="Benches" />

{#if data.benches.status === 'no-active-workspace'}
  <p class="panel muted" role="status">No active workspace</p>
{:else if data.benches.status !== 'loaded'}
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
      viewerId={data.viewer.id}
      linkToBench
      message={messageBench === bench.benchId ? message : null}
      messageSetting={form?.benches.setting}
    />
  {/each}
{/if}

<style>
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
