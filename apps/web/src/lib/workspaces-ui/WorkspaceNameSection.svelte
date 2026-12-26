<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { tick } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import type { Workspace } from '#lib/api/workspaces/workspace-contracts.ts';
  import type { WorkspaceChange } from '#lib/workspaces/workspace-change.ts';

  let {
    workspace,
    canRename,
    changes,
  }: {
    workspace: Workspace;
    canRename: boolean;
    changes: WorkspaceChange;
  } = $props();

  let editing = $state(false);
  let entered = $state('');
  let busy = $state(false);
  let error = $state<string | null>(null);
  let input = $state<HTMLInputElement | null>(null);
  let renameButton = $state<HTMLButtonElement | null>(null);

  const edit = async (): Promise<void> => {
    entered = workspace.name;
    error = null;
    editing = true;
    await tick();
    input?.focus();
  };

  const close = async (): Promise<void> => {
    editing = false;
    await tick();
    renameButton?.focus();
  };

  const save = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    const name = entered.trim();
    if (busy || name === '') return;
    busy = true;
    error = null;

    const outcome = await changes.rename({ workspaceId: workspace.id, name });
    if (outcome.kind === 'failed' || outcome.kind === 'stale') {
      error = outcome.message;
    }
    if (outcome.kind === 'done' || outcome.kind === 'stale') {
      await invalidateAll();
      await close();
    }
    busy = false;
  };
</script>

<section class="panel" aria-label="Name">
  {#if editing && canRename}
    <form class="edit" onsubmit={save}>
      <div class="auth-field">
        <label for="workspace-name">Name</label>
        <input
          id="workspace-name"
          type="text"
          autocomplete="off"
          maxlength="200"
          required
          bind:this={input}
          bind:value={entered}
        />
      </div>
      <div class="actions">
        <button class="auth-button small" type="submit" disabled={busy}>
          Save
        </button>
        <button
          class="auth-button quiet small"
          type="button"
          disabled={busy}
          onclick={close}
        >
          Cancel
        </button>
      </div>
    </form>
  {:else}
    <div class="row">
      <h2>{workspace.name}</h2>
      {#if canRename}
        <button
          class="auth-button quiet small"
          type="button"
          bind:this={renameButton}
          onclick={edit}
        >
          Rename
        </button>
      {/if}
    </div>
  {/if}
  {#if error}
    <p class="auth-error" role="alert">{error}</p>
  {/if}
</section>

<style>
  .panel {
    display: grid;
    gap: var(--space-3);
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  h2 {
    min-width: 0;
    overflow-wrap: anywhere;
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .edit {
    display: grid;
    gap: var(--space-3);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
</style>
