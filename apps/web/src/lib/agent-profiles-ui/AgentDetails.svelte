<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import AgentPanel from '#lib/agent-profiles-ui/AgentPanel.svelte';
  import PersonaField from '#lib/agent-profiles-ui/PersonaField.svelte';
  import {
    type AgentProfile,
    agentProfileNameLimit,
  } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
  import { PendingSaveSvelte } from '#lib/agent-profiles/pending-save.svelte.ts';

  let {
    profile,
    message,
    saved,
  }: {
    profile: AgentProfile;
    /** Why the last change to the name or persona was refused, or `null`. */
    message: string | null;
    /** Whether the name and persona were just saved. */
    saved: boolean;
  } = $props();

  const details = new PendingSaveSvelte();
  const formId = 'agent-details';
  /** Whether the fields were edited since the last save, which makes "Saved" stale. */
  let changed = $state(false);
</script>

<AgentPanel label="Agent">
  <div
    class="auth-form"
    oninput={() => {
      changed = true;
    }}
  >
    <form
      id={formId}
      method="POST"
      action="?/save"
      novalidate
      use:enhance={(input) => {
        changed = false;
        return details.submit(input);
      }}
    >
      <div class="auth-field">
        <label for="agent-name">Name</label>
        <input
          id="agent-name"
          name="name"
          maxlength={agentProfileNameLimit}
          autocomplete="off"
          value={profile.name}
        />
      </div>
    </form>

    <PersonaField
      {formId}
      persona={profile.persona}
      enabled={profile.personaEnabled}
    />

    {#if message !== null}
      <p class="auth-error" role="alert">{message}</p>
    {:else if saved && !changed}
      <p class="saved" role="status">Saved</p>
    {/if}

    <button class="auth-button save" type="submit" form={formId}>Save</button>
  </div>
</AgentPanel>

<style>
  .save {
    justify-self: start;
  }

  .saved {
    color: var(--ok);
    font-size: var(--font-size-sm);
  }
</style>
