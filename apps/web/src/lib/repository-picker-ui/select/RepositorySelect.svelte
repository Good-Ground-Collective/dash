<script lang="ts">
  import { untrack } from 'svelte';
  import '#lib/auth-ui/auth-form.css';
  import { BrowserRepositoryMemory } from '#lib/repository-picker/browser-repository-memory.ts';
  import { RepositoryChoices } from '#lib/repository-picker/repository-choices.ts';

  let {
    id,
    workspaceId,
    repositories,
    suggested = [],
    picked = $bindable(''),
    labelHidden = false,
    describedBy,
  }: {
    id: string;
    /** The workspace the choice is remembered for, `null` to remember none. */
    workspaceId: string | null;
    /** The full names to offer, `null` when they couldn't be read. */
    repositories: readonly string[] | null;
    /** The full names to offer first. */
    suggested?: readonly string[];
    /** The repository chosen now, `''` while none is. */
    picked?: string;
    /** Whether the label is left to screen readers, where the surroundings already name the list. */
    labelHidden?: boolean;
    /** The id of the text that says more about the chosen repository. */
    describedBy?: string | undefined;
  } = $props();

  const options = $derived(
    RepositoryChoices.suggestedFirst({
      repositories: repositories ?? [],
      suggested,
    }),
  );
  /** The stored choice is read only in the effect, so the server's markup and the first render agree. */
  const memory = $derived(
    workspaceId === null ? null : new BrowserRepositoryMemory({ workspaceId }),
  );

  /** Browsers submit a list's form on Enter, and choosing a repository must send nothing. */
  function keepEnterFromSubmitting(event: KeyboardEvent): void {
    if (event.key === 'Enter') event.preventDefault();
  }

  $effect(() => {
    const names = options;
    const remembered = memory;
    untrack(() => {
      picked =
        remembered === null
          ? RepositoryChoices.listedName({ repositories: names, name: picked })
          : remembered.restore({ repositories: names, picked });
    });
  });
</script>

<div class="auth-field">
  <label for={id} class:visually-hidden={labelHidden}>Repository</label>
  <select
    {id}
    name="repository"
    aria-describedby={describedBy}
    disabled={options.length === 0}
    bind:value={picked}
    onchange={(event) => memory?.remember(event.currentTarget.value)}
    onkeydown={keepEnterFromSubmitting}
  >
    {#if repositories === null}
      <option value="">Repositories didn’t load</option>
    {:else if options.length === 0}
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
