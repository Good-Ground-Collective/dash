<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import TaskBenchSelect from '#lib/tasks-ui/TaskBenchSelect.svelte';
  import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';

  let {
    id,
    action,
    label,
    submitLabel,
    benches,
    preferred = null,
    message = null,
    question = null,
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
  } = $props();
</script>

<form class="auth-form" method="POST" {action} use:enhance>
  <div class="auth-field">
    <label for={`${id}-question`}>{label}</label>
    <textarea id={`${id}-question`} name="question" rows="3"
      >{question ?? ''}</textarea
    >
    <p class="hint">Up to 4,000 characters.</p>
  </div>
  <TaskBenchSelect id={`${id}-bench`} {benches} {preferred} />
  {#if message !== null}
    <p class="auth-error" role="alert">{message}</p>
  {/if}
  <div>
    <button type="submit" class="auth-button">{submitLabel}</button>
  </div>
</form>
