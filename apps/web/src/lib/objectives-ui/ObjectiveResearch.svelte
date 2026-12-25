<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { page } from '$app/state';
  import { ObjectiveTabs } from '#lib/objectives/tabs/objective-tabs.ts';
  import HomeSection from '#lib/home-ui/HomeSection.svelte';
  import type { ObjectiveResearchState } from '#lib/tasks/objective-research-state.ts';
  import TaskQuestionForm from '#lib/tasks-ui/TaskQuestionForm.svelte';
  import ThreadList from '#lib/tasks-ui/ThreadList.svelte';
  import type { TaskFormOutcome } from '#lib/tasks/task-action-result.ts';

  /**
   * The research linked to the objective: a “Research this” button that opens the Tasks page's
   * question box and starts a linked task, and the linked threads with their state and a link to
   * each answer. A refused question opens the box again with what was typed.
   */
  let {
    research,
    refusal = null,
  }: {
    research: ObjectiveResearchState;
    refusal?: TaskFormOutcome | null;
  } = $props();

  let opened = $state<boolean | null>(null);
  const asking = $derived(
    opened ?? (refusal !== null || page.url.searchParams.has('ask')),
  );

  /** Without JavaScript the button submits its form, and the address opens the box instead. */
  function toggle(event: MouseEvent): void {
    event.preventDefault();
    opened = !asking;
  }
</script>

<HomeSection id="objective-research-title" title="Research">
  {#snippet aside()}
    <form method="GET">
      <input type="hidden" name="tab" value="work" />
      <button
        type="submit"
        name="ask"
        value="research"
        class="auth-button quiet small"
        aria-expanded={asking}
        aria-controls="objective-research-box"
        onclick={toggle}
      >
        Research this
      </button>
    </form>
  {/snippet}
  {#if asking}
    <div class="box" id="objective-research-box">
      <TaskQuestionForm
        id="objective-research"
        action={ObjectiveTabs.action({ url: page.url, name: 'research' })}
        label="Question"
        submitLabel="Ask"
        benches={research.benches}
        message={refusal?.form === 'ask' ? refusal.message : null}
        question={refusal?.form === 'ask' ? refusal.question : null}
      />
    </div>
  {/if}
  {#if research.threads === null}
    <p class="notice" role="status">
      Mission Control didn’t send the research on this objective. Reload to try
      again.
    </p>
  {:else}
    <ThreadList
      threads={research.threads}
      benches={research.benches}
      showing="open"
      empty="No research on this yet. Use Research this to ask a bench about it."
      answerLinks
    />
  {/if}
</HomeSection>

<style>
  .box {
    padding: var(--space-4);
  }

  .notice {
    margin: 0;
    padding: var(--space-4);
    color: var(--warn);
  }
</style>
