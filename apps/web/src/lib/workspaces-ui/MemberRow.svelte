<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import type { WorkspaceRole } from '#lib/api/workspaces/workspace-invite-contracts.ts';
  import type { WorkspaceMember } from '#lib/api/workspaces/workspace-member-contracts.ts';
  import ConfirmDialog from '#lib/dialogs-ui/ConfirmDialog.svelte';
  import Chip from '#lib/objectives-ui/Chip.svelte';
  import MemberMenu from '#lib/workspaces-ui/MemberMenu.svelte';
  import { inviteWording } from '#lib/workspaces/invite-wording.ts';

  let {
    member,
    workspaceName,
    self,
    canChangeRole,
    canRemove,
    busy,
    error,
    onChangeRole,
    onRemove,
    onLeave,
  }: {
    member: WorkspaceMember;
    workspaceName: string;
    /** Whether the row is the signed-in person's own, which offers Leave instead of Remove. */
    self: boolean;
    canChangeRole: boolean;
    canRemove: boolean;
    busy: boolean;
    error: string | null;
    onChangeRole: (role: WorkspaceRole) => void;
    onRemove: () => void;
    onLeave: () => void;
  } = $props();

  let removing = $state(false);

  const removable = $derived(canRemove && !self);
</script>

<li class="member">
  <div class="facts">
    <Chip tone="neutral">{inviteWording.role(member.role)}</Chip>
    <span class="name">{member.name}</span>
  </div>
  <div class="actions">
    {#if self}
      <ConfirmDialog
        triggerLabel="Leave"
        triggerAriaLabel="Leave {workspaceName}"
        title={`Leave “${workspaceName}”?`}
        confirmLabel="Leave workspace"
        disabled={busy}
        onConfirm={onLeave}
      />
    {/if}
    {#if canChangeRole || removable}
      <MemberMenu
        name={member.name}
        role={member.role}
        {canChangeRole}
        canRemove={removable}
        {busy}
        {onChangeRole}
        onRemove={() => (removing = true)}
      />
    {/if}
  </div>
  {#if removable}
    <ConfirmDialog
      title={`Remove ${member.name}?`}
      confirmLabel="Remove member"
      disabled={busy}
      onConfirm={onRemove}
      bind:open={removing}
    />
  {/if}
  {#if error}
    <p class="auth-error" role="alert">{error}</p>
  {/if}
</li>

<style>
  .member {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: var(--touch-target);
    padding: var(--space-2) var(--density-panel);
  }

  .facts {
    display: flex;
    flex: 1 1 10rem;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
  }

  .name {
    min-width: 0;
    overflow-wrap: anywhere;
    font-weight: var(--font-weight-medium);
  }

  .actions {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
  }

  .auth-error {
    flex-basis: 100%;
  }
</style>
