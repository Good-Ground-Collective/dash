<script lang="ts">
  import HomeSection from '#lib/home-ui/HomeSection.svelte';
  import TaskQuestionForm from '#lib/tasks-ui/TaskQuestionForm.svelte';
  import type { TaskFormOutcome } from '#lib/tasks/task-action-result.ts';
  import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';

  let {
    benches,
    refusal = null,
  }: {
    benches: TaskBenchChoices | null;
    refusal?: TaskFormOutcome | null;
  } = $props();
</script>

<HomeSection id="research-title" title="Research">
  {#snippet aside()}Ask a bench to look into it{/snippet}
  <div class="box">
    <TaskQuestionForm
      id="research"
      action="?/ask"
      label="Question"
      submitLabel="Ask"
      {benches}
      offersChat
      message={refusal?.form === 'ask' ? refusal.message : null}
      question={refusal?.form === 'ask' ? refusal.question : null}
    />
  </div>
</HomeSection>

<style>
  .box {
    padding: var(--space-4);
  }
</style>
