<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import ToggleSwitch from '#lib/agent-profiles-ui/ToggleSwitch.svelte';
  import { agentProfilePersonaLimit } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
  import { PendingSaveSvelte } from '#lib/agent-profiles/pending-save.svelte.ts';

  /** The persona's text, saved with the form `formId`, under its own switch. */
  let {
    formId,
    persona,
    enabled,
  }: {
    formId: string;
    persona: string;
    enabled: boolean;
  } = $props();

  const toggle = new PendingSaveSvelte();
</script>

<div class="auth-field">
  <div class="heading">
    <label for="agent-persona">Persona</label>
    <ToggleSwitch
      action="?/persona"
      label="Use persona"
      on={enabled}
      busy={toggle.busy}
      submit={toggle.submit}
    />
  </div>
  <textarea
    id="agent-persona"
    name="persona"
    form={formId}
    rows="8"
    maxlength={agentProfilePersonaLimit}
    value={persona}></textarea>
</div>

<style>
  textarea {
    font: inherit;
  }

  .heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }
</style>
