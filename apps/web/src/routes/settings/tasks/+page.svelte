<script lang="ts">
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import TaskSettingsForm from '#lib/tasks-ui/TaskSettingsForm.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const message = $derived(form?.taskSettings.message ?? null);
  const slotRefusals = $derived(form?.taskSettings.slotRefusals ?? {});
  const saved = $derived(
    form !== null && message === null && Object.keys(slotRefusals).length === 0,
  );
</script>

<SettingsPageTitle title="Tasks" />

<p class="intro">
  A research task is a full agent with a shell, so it runs on one of your
  benches, using that machine’s settings, plugins, logins and clones. A task
  goes to the default bench unless you pick another when you ask. Dash never
  picks a bench for you. A bench needs to be paired again once to allow tasks,
  on the <a href="/pair">pairing page</a>.
</p>

<section class="panel" aria-label="Default bench and limits">
  {#if data.taskSettings === null}
    <p class="muted">
      Mission Control didn’t send your benches. Reload to try again.
    </p>
  {:else if data.taskSettings.benches.length === 0}
    <p class="muted">
      You have no benches yet. Pair one on the
      <a href="/pair">pairing page</a>, and it appears here.
    </p>
  {:else}
    <TaskSettingsForm
      choices={data.taskSettings}
      {message}
      {slotRefusals}
      {saved}
    />
  {/if}
</section>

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
