<script lang="ts">
  import HomeSection from '#lib/home-ui/HomeSection.svelte';
  import TaskQuestionForm from '#lib/tasks-ui/TaskQuestionForm.svelte';
  import type { TaskFormOutcome } from '#lib/tasks/task-action-result.ts';
  import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';

  let {
    benches,
    sameBenchId,
    refusal = null,
  }: {
    benches: TaskBenchChoices | null;
    /** Preselected in the bench choice: where the thread's latest task ran. */
    sameBenchId: string | null;
    refusal?: TaskFormOutcome | null;
  } = $props();
</script>

<HomeSection id="follow-up-title" title="Follow up">
  {#snippet aside()}Starts a new task with the earlier answer as context{/snippet}
  <div class="box">
    <TaskQuestionForm
      id="follow-up"
      action="?/followUp"
      label="Question"
      submitLabel="Follow up"
      {benches}
      preferred={sameBenchId}
      message={refusal?.form === 'followUp' ? refusal.message : null}
      question={refusal?.form === 'followUp' ? refusal.question : null}
    />
  </div>
</HomeSection>

<style>
  .box {
    padding: var(--space-4);
  }
</style>
