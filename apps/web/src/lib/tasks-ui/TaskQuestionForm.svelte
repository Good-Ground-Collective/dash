<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import { untrack } from 'svelte';
  import LocalNetworkRow from '#lib/tasks-ui/LocalNetworkRow.svelte';
  import TaskBenchSelect from '#lib/tasks-ui/TaskBenchSelect.svelte';
  import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';
  import { TaskBenchOptions } from '#lib/tasks/task-bench-options.ts';

  let {
    id,
    action,
    label,
    submitLabel,
    benches,
    preferred = null,
    message = null,
    question = null,
    offersChat = false,
  }: {
    id: string;
    action: string;
    label: string;
    submitLabel: string;
    benches: TaskBenchChoices | null;
    preferred?: string | null;
    /** Why Mission Control or Dash didn't take the question. */
    message?: string | null;
    /** What was typed before it was refused, so a failed send keeps it. */
    question?: string | null;
    /** Whether the box offers Chat beside Research, when the bench picked supports it. */
    offersChat?: boolean;
  } = $props();

  let picked = $state(
    untrack(() => TaskBenchOptions.preset({ choices: benches, preferred })),
  );
  let kind = $state<'research' | 'chat'>('research');
  let localNetwork = $state(false);
  const chatOffered = $derived(
    offersChat && TaskBenchOptions.supportsChat({ choices: benches, picked }),
  );
  const chatting = $derived(chatOffered && kind === 'chat');
</script>

<form class="auth-form" method="POST" {action} use:enhance>
  <div class="auth-field">
    <label for={`${id}-question`}>{label}</label>
    <textarea id={`${id}-question`} name="question" rows="3"
      >{question ?? ''}</textarea
    >
    <p class="hint">Up to 4,000 characters.</p>
  </div>
  <TaskBenchSelect id={`${id}-bench`} {benches} bind:picked />
  {#if chatOffered}
    <fieldset class="kind">
      <legend>What to start</legend>
      <label class="choice">
        <input type="radio" name="kind" value="research" bind:group={kind} />
        Research
      </label>
      <label class="choice">
        <input type="radio" name="kind" value="chat" bind:group={kind} />
        Chat
      </label>
    </fieldset>
  {/if}
  {#if chatting}
    <LocalNetworkRow
      id={`${id}-local-network`}
      on={localNetwork}
      onchange={(on) => (localNetwork = on)}
    />
  {/if}
  {#if message !== null}
    <p class="auth-error" role="alert">{message}</p>
  {/if}
  <div>
    <button type="submit" class="auth-button">
      {chatting ? 'Start chat' : submitLabel}
    </button>
  </div>
</form>

<style>
  .kind {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-4);
    margin: 0;
    padding: 0;
    border: 0;
  }

  legend {
    padding: 0;
    margin-bottom: var(--space-1);
    font-weight: var(--font-weight-medium);
  }

  .choice {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
  }
</style>
