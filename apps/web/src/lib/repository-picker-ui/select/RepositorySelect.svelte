<script lang="ts">
  import { untrack } from 'svelte';
  import { BrowserRepositoryMemory } from '#lib/repository-picker/browser-repository-memory.ts';
  import { RepositoryChoices } from '#lib/repository-picker/repository-choices.ts';

  let {
    id,
    form,
    workspaceId,
    repositories,
    suggested = [],
    picked = $bindable(''),
  }: {
    id: string;
    /** The id of the form the choice is posted with, where the list sits outside it. */
    form?: string | undefined;
    workspaceId: string;
    /** The full names to offer, `null` when they couldn't be read. */
    repositories: readonly string[] | null;
    /** The full names to offer first. */
    suggested?: readonly string[];
    /** The repository chosen now, `''` while none is. */
    picked?: string;
  } = $props();

  const options = $derived(
    RepositoryChoices.suggestedFirst({
      repositories: repositories ?? [],
      suggested,
    }),
  );
  /** Recalled only in an effect, so the server's markup and the first render agree. */
  const memory = $derived(new BrowserRepositoryMemory({ workspaceId }));

  $effect(() => {
    const names = options;
    const remembered = memory;
    untrack(() => {
      picked =
        RepositoryChoices.spelling({ repositories: names, name: picked }) ||
        remembered.recall(names);
    });
  });
</script>

<div class="auth-field">
  <label for={id}>Repository</label>
  <select
    {id}
    {form}
    name="repository"
    disabled={options.length === 0}
    bind:value={picked}
    onchange={(event) => memory.remember(event.currentTarget.value)}
  >
    {#if options.length === 0}
      <option value="">No repositories</option>
    {:else}
      <option value="">Choose a repository</option>
      {#each options as fullName (fullName)}
        <option value={fullName}>{fullName}</option>
      {/each}
    {/if}
  </select>
</div>

<style>
  select {
    width: 100%;
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--bg);
    color: var(--ink);
  }
</style>
