<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { invalidateAll } from '$app/navigation';
  import { API_BASE_URL } from '$app/env/public';
  import type {
    MyWorkspaces,
    Workspace,
  } from '#lib/api/workspaces/workspace-contracts.ts';
  import { HttpWorkspaces } from '#lib/api/workspaces/workspaces.ts';
  import { HttpPasskeyAuth } from '#lib/auth/passkey-auth.ts';
  import { passkeyWording } from '#lib/auth/passkey-wording.ts';
  import ConfirmDialog from '#lib/dialogs-ui/ConfirmDialog.svelte';
  import FreshSignInPrompt from '#lib/workspaces-ui/FreshSignInPrompt.svelte';
  import type { WorkspaceChange } from '#lib/workspaces/workspace-change.ts';
  import {
    NextWorkspaceDeparture,
    type WorkspaceDeparture,
  } from '#lib/workspaces/workspace-departure.ts';

  let {
    workspace,
    workspaces,
    canDelete,
    changes,
  }: {
    workspace: Workspace;
    workspaces: MyWorkspaces;
    canDelete: boolean;
    changes: WorkspaceChange;
  } = $props();

  const auth = HttpPasskeyAuth.inBrowser({ baseUrl: API_BASE_URL });
  const departure: WorkspaceDeparture = new NextWorkspaceDeparture({
    workspaces: HttpWorkspaces.inBrowser({ baseUrl: API_BASE_URL }),
  });

  let busy = $state(false);
  let needsSignIn = $state(false);
  let error = $state<string | null>(null);

  const remove = async (): Promise<void> => {
    const joined = workspaces;
    const from = workspace.id;
    busy = true;
    error = null;
    needsSignIn = false;

    const outcome = await changes.delete({ workspaceId: from });
    if (outcome.kind === 'done') {
      await departure.moveOn({ from, workspaces: joined });
      window.location.assign('/');
      return;
    }

    if (outcome.kind === 'not-fresh') needsSignIn = true;
    else error = outcome.message;
    if (outcome.kind === 'stale') await invalidateAll();
    busy = false;
  };

  const confirmAndRetry = async (): Promise<void> => {
    busy = true;
    error = null;
    try {
      await auth.signIn({ autofill: false });
    } catch (cause) {
      if (passkeyWording.isCancellation(cause)) needsSignIn = false;
      else error = passkeyWording.explain(cause);
      busy = false;
      return;
    }
    await remove();
  };
</script>

{#if needsSignIn}
  <FreshSignInPrompt {busy} onConfirm={() => void confirmAndRetry()} />
{/if}

{#if canDelete || error}
  <section class="panel" aria-label="Delete workspace">
    {#if canDelete}
      <ConfirmDialog
        triggerLabel="Delete workspace"
        triggerAriaLabel="Delete workspace"
        title={`Delete “${workspace.name}”?`}
        confirmLabel="Delete"
        disabled={busy}
        onConfirm={() => void remove()}
      />
    {/if}
    {#if error}
      <p class="auth-error" role="alert">{error}</p>
    {/if}
  </section>
{/if}

<style>
  .panel {
    display: grid;
    justify-items: end;
    gap: var(--space-3);
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }
</style>
