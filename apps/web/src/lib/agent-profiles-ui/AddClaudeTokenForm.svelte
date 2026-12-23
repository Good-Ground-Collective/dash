<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onMount } from 'svelte';
  import type { ClaudeTokenOutcome } from '#lib/agent-profiles/claude-token-change.ts';

  let {
    busy,
    onAdd,
  }: {
    busy: boolean;
    onAdd: (input: {
      label: string;
      token: string;
    }) => Promise<ClaudeTokenOutcome>;
  } = $props();

  let label = $state('');
  let token = $state('');
  let problem = $state<Extract<ClaudeTokenOutcome, { kind: 'problem' }> | null>(
    null,
  );
  let mounted = $state(false);

  const add = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    problem = null;
    const outcome = await onAdd({ label: label.trim(), token: token.trim() });
    if (outcome.kind === 'saved') {
      label = '';
      token = '';
    } else if (outcome.kind === 'problem') {
      problem = outcome;
    }
  };

  onMount(() => {
    mounted = true;
  });
</script>

<form class="add" aria-label="Add a Claude token" onsubmit={add}>
  <div class="auth-field">
    <label for="claude-token-label">Label</label>
    <input
      id="claude-token-label"
      autocomplete="off"
      maxlength="100"
      required
      aria-invalid={problem?.field === 'label'}
      bind:value={label}
    />
  </div>
  <div class="auth-field">
    <label for="claude-token-value">Token</label>
    <input
      id="claude-token-value"
      type="password"
      class="mono"
      autocomplete="off"
      autocapitalize="none"
      spellcheck="false"
      required
      aria-invalid={problem !== null && problem.field !== 'label'}
      bind:value={token}
    />
  </div>
  <button class="auth-button" type="submit" disabled={busy || !mounted}>
    Add
  </button>
  {#if problem !== null}
    <p class="auth-error" role="alert">{problem.message}</p>
  {/if}
</form>

<style>
  .add {
    display: grid;
    gap: var(--space-3);
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  button {
    justify-self: start;
  }

  input {
    min-width: 0;
  }
</style>
