<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import type { AgentProfile } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
  import { PendingSaveSvelte } from '#lib/agent-profiles/pending-save.svelte.ts';
  import ConfirmDialog from '#lib/dialogs-ui/ConfirmDialog.svelte';
  import Chip from '#lib/objectives-ui/Chip.svelte';

  let {
    profile,
    message,
  }: {
    profile: AgentProfile;
    message: string | null;
  } = $props();

  const saving = new PendingSaveSvelte();
  const archived = $derived(profile.archivedAt !== null);
  const verb = $derived(archived ? 'Unarchive' : 'Archive');
  let form: HTMLFormElement | undefined = $state();
</script>

<div class="standing">
  <div>
    {#if archived}
      <Chip tone="neutral">Archived</Chip>
    {/if}
  </div>
  <ConfirmDialog
    triggerLabel={verb}
    triggerAriaLabel="{verb} {profile.name}"
    title="{verb} {profile.name}?"
    confirmLabel={verb}
    cancelLabel="Cancel"
    confirmTone={archived ? 'primary' : 'danger'}
    disabled={saving.busy}
    onConfirm={() => form?.requestSubmit()}
  />
</div>

<form
  bind:this={form}
  method="POST"
  action="?/archive"
  use:enhance={saving.submit}
  hidden
>
  <input type="hidden" name="archived" value={String(!archived)} />
</form>

{#if message !== null}
  <p class="auth-error" role="alert">{message}</p>
{/if}

<style>
  .standing {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }
</style>
