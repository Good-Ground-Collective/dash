<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { API_BASE_URL } from '$app/env/public';
  import type { WorkspaceRole } from '#lib/api/workspaces/workspace-invite-contracts.ts';
  import { HttpWorkspaceInvites } from '#lib/api/workspaces/workspace-invites.ts';
  import CopyOnceDialog from '#lib/dialogs-ui/CopyOnceDialog.svelte';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import CreateInviteDialog from '#lib/workspaces-ui/CreateInviteDialog.svelte';
  import InviteRow from '#lib/workspaces-ui/InviteRow.svelte';
  import {
    type InviteChangeOutcome,
    type InviteChange,
    SettingsInviteChange,
  } from '#lib/workspaces/invite-change.ts';
  import { inviteWording } from '#lib/workspaces/invite-wording.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const changes: InviteChange = new SettingsInviteChange({
    invites: HttpWorkspaceInvites.inBrowser({ baseUrl: API_BASE_URL }),
  });

  let busy = $state(false);
  let creating = $state(false);
  let createError = $state<string | null>(null);
  let error = $state<string | null>(null);
  let link = $state<string | null>(null);
  let now = $state(new Date());

  const listing = $derived(data.workspaceInvites);

  /** Shows what a change came to, loading the list again after anything that altered it. */
  const settle = async (outcome: InviteChangeOutcome): Promise<void> => {
    if (outcome.kind === 'failed') return;
    if (outcome.kind === 'created') {
      creating = false;
      link = inviteWording.link({
        origin: window.location.origin,
        token: outcome.token,
      });
    }
    if (outcome.kind === 'stale') {
      creating = false;
      error = outcome.message;
    }
    now = new Date();
    await invalidateAll();
  };

  const create = async (role: WorkspaceRole): Promise<void> => {
    if (busy) return;
    busy = true;
    error = null;
    createError = null;

    const outcome = await changes.create({ role });
    if (outcome.kind === 'failed') createError = outcome.message;
    await settle(outcome);
    busy = false;
  };

  const revoke = async (id: string): Promise<void> => {
    if (busy) return;
    busy = true;
    error = null;

    const outcome = await changes.revoke({ id });
    if (outcome.kind === 'failed') error = outcome.message;
    await settle(outcome);
    busy = false;
  };

  $effect(() => {
    if (!creating) createError = null;
  });
</script>

<header class="heading">
  <SettingsPageTitle title="Invites" />
  {#if listing.status === 'loaded'}
    <CreateInviteDialog
      bind:open={creating}
      {busy}
      error={createError}
      onCreate={(role) => void create(role)}
    />
  {/if}
</header>

{#if error}
  <p class="auth-error" role="alert">{error}</p>
{/if}

{#if listing.status === 'not-allowed'}
  <p class="panel muted" role="status">You can’t manage invites</p>
{:else if listing.status === 'no-active-workspace'}
  <p class="panel muted" role="status">No active workspace</p>
{:else if listing.status === 'unavailable'}
  <p class="panel muted" role="status">Invites are unavailable</p>
{:else if listing.invites.length === 0}
  <p class="panel muted">No invites</p>
{:else}
  <ul class="invites" aria-label="Invites">
    {#each listing.invites as invite, index (invite.id)}
      <InviteRow
        {invite}
        position={index + 1}
        {now}
        {busy}
        onRevoke={() => void revoke(invite.id)}
      />
    {/each}
  </ul>
{/if}

<CopyOnceDialog
  value={link}
  title="Invite link"
  fieldId="invite-link"
  fieldLabel="Invite link"
  copyLabel="Copy link"
  copyFailed="Couldn’t copy"
  doneLabel="Done"
  onDone={() => (link = null)}
/>

<style>
  .heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .panel {
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .muted {
    color: var(--ink-muted);
  }

  .invites {
    margin: 0;
    padding: 0;
    list-style: none;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .invites > :global(li + li) {
    border-top: var(--border-divider) solid var(--line-divider);
  }
</style>
