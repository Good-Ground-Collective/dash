<script lang="ts">
  import type { OpenInvite } from '#lib/api/workspaces/workspace-invite-contracts.ts';
  import ConfirmDialog from '#lib/dialogs-ui/ConfirmDialog.svelte';
  import Chip from '#lib/objectives-ui/Chip.svelte';
  import { inviteWording as wording } from '#lib/workspaces/invite-wording.ts';

  let {
    invite,
    position,
    now,
    busy,
    onRevoke,
  }: {
    invite: OpenInvite;
    /** Where the row sits in the list, from 1, which tells alike invites apart. */
    position: number;
    now: Date;
    busy: boolean;
    onRevoke: () => void;
  } = $props();

  const role = $derived(wording.role(invite.role));
  const expiry = $derived(wording.expiry(invite.expiresAt, now));
</script>

<li class="invite">
  <div class="facts">
    <Chip tone="neutral">{role}</Chip>
    <span class="expiry">{expiry}</span>
  </div>
  <ConfirmDialog
    triggerLabel="Revoke"
    triggerAriaLabel="Revoke {role} invite {position}, {expiry.toLowerCase()}"
    title="Revoke this invite?"
    confirmLabel="Revoke invite"
    disabled={busy}
    onConfirm={onRevoke}
  />
</li>

<style>
  .invite {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-3) var(--density-panel);
  }

  .facts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
    min-width: 0;
  }

  .expiry {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }
</style>
