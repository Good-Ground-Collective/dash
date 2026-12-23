<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { tick } from 'svelte';
  import type { ClaudeTokenOutcome } from '#lib/agent-profiles/claude-token-change.ts';
  import { LentAgentCount } from '#lib/agent-profiles-ui/lent-agent-count.ts';
  import type { ListedClaudeToken } from '#lib/api/claude-tokens/claude-token-contracts.ts';
  import ConfirmDialog from '#lib/dialogs-ui/ConfirmDialog.svelte';
  import Chip from '#lib/objectives-ui/Chip.svelte';

  let {
    token,
    busy,
    onRename,
    onReplace,
    onRemove,
  }: {
    token: ListedClaudeToken;
    busy: boolean;
    onRename: (label: string) => Promise<ClaudeTokenOutcome>;
    onReplace: (value: string) => Promise<ClaudeTokenOutcome>;
    onRemove: () => Promise<ClaudeTokenOutcome>;
  } = $props();

  let editing = $state<'label' | 'value' | null>(null);
  let entered = $state('');
  let problem = $state<Extract<ClaudeTokenOutcome, { kind: 'problem' }> | null>(
    null,
  );
  let input = $state<HTMLInputElement | null>(null);
  let renameButton = $state<HTMLButtonElement | null>(null);
  let replaceButton = $state<HTMLButtonElement | null>(null);

  let fieldId = $derived(`claude-token-${token.id}`);
  let lentCount = $derived(LentAgentCount.phrase(token.lentTo.length));

  const edit = async (field: 'label' | 'value'): Promise<void> => {
    editing = field;
    entered = field === 'label' ? token.label : '';
    problem = null;
    await tick();
    input?.focus();
  };

  const close = async (): Promise<void> => {
    const opener = editing;
    editing = null;
    entered = '';
    problem = null;
    await tick();
    (opener === 'label' ? renameButton : replaceButton)?.focus();
  };

  const showProblem = (outcome: ClaudeTokenOutcome): void => {
    problem = outcome.kind === 'problem' ? outcome : null;
  };

  const save = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    const change = editing === 'label' ? onRename : onReplace;
    const outcome = await change(entered.trim());
    if (outcome.kind === 'saved') await close();
    else showProblem(outcome);
  };
</script>

<li class="token">
  <div class="text">
    <h2>{token.label}</h2>
    <p class="muted mono">…{token.lastFour}</p>
    {#if token.agentNames === null}
      {#if token.lentTo.length > 0}
        <p class="muted lent">Lent to {lentCount}</p>
      {/if}
    {:else if token.agentNames.length > 0}
      <ul class="agents" aria-label={`Agents ${token.label} is lent to`}>
        {#each token.agentNames as name (name)}
          <li>{name}</li>
        {/each}
      </ul>
    {/if}
  </div>

  {#if editing === null}
    <div class="controls">
      <span>
        {#if token.broken}
          <Chip tone="p1">Broken</Chip>
        {/if}
      </span>
      <div class="actions">
        <button
          class="auth-button quiet small"
          type="button"
          disabled={busy}
          aria-label={`Rename ${token.label}`}
          bind:this={renameButton}
          onclick={() => edit('label')}
        >
          Rename
        </button>
        <button
          class="auth-button quiet small"
          type="button"
          disabled={busy}
          aria-label={`Replace ${token.label}`}
          bind:this={replaceButton}
          onclick={() => edit('value')}
        >
          Replace
        </button>
        <ConfirmDialog
          triggerLabel="Remove"
          triggerAriaLabel={`Remove ${token.label}`}
          title={`Remove “${token.label}”?`}
          description="Agents lose this token."
          confirmLabel="Remove token"
          disabled={busy}
          onConfirm={() => void onRemove().then(showProblem)}
        />
      </div>
    </div>
  {:else}
    <form class="edit" onsubmit={save}>
      <div class="auth-field">
        <label for={fieldId}>
          {editing === 'label' ? 'Label' : 'New token'}
        </label>
        <input
          id={fieldId}
          type={editing === 'label' ? 'text' : 'password'}
          class={{ mono: editing === 'value' }}
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          maxlength={editing === 'label' ? 100 : undefined}
          required
          aria-invalid={problem?.field ===
            (editing === 'label' ? 'label' : 'token')}
          bind:this={input}
          bind:value={() => entered, (value: string) => (entered = value)}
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
  {/if}

  {#if problem !== null}
    <p class="auth-error" role="alert">{problem.message}</p>
  {/if}
</li>

<style>
  .token {
    display: grid;
    gap: var(--space-3);
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .text {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
    overflow-wrap: anywhere;
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .muted {
    color: var(--ink-muted);
  }

  .mono {
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
  }

  .lent {
    font-size: var(--font-size-sm);
  }

  .agents {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--font-size-sm);
  }

  .agents li {
    padding: 1px var(--space-2);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-pill);
  }

  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-left: auto;
  }

  .edit {
    display: grid;
    gap: var(--space-3);
  }

  .edit .actions {
    justify-content: flex-start;
    margin-left: 0;
  }

  @media (width < 40rem) {
    .controls {
      gap: var(--space-2);
    }

    .actions :global(.auth-button.small) {
      padding: 0 var(--space-2);
    }
  }
</style>
