<script lang="ts">
  import { page } from '$app/state';
  import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';
  import type { QuestionPageData } from '#lib/server/questions/question-loader.ts';
  import StudioAnswered from '#lib/artifacts-ui/studio/StudioAnswered.svelte';
  import StudioQuestion from '#lib/artifacts-ui/studio/StudioQuestion.svelte';

  /** `/questions/:id`: the open question the loader found, how it ended when it has closed, or the line that says Mission Control could not send it. `?artifact=` names the artifact to open. The question is keyed so a Studio link followed from another question starts over. */
  let { data }: { data: QuestionPageData } = $props();

  let artifactId = $derived(page.url.searchParams.get('artifact'));
  let loaded = $derived(data.state.status === 'loaded' ? data.state : null);
  let answered = $derived(data.state.status === 'answered' ? data.state : null);
</script>

{#if loaded !== null}
  {#key loaded.question.ask.questionId}
    <StudioQuestion
      question={loaded.question}
      comments={loaded.comments}
      {artifactId}
    />
  {/key}
{:else if answered !== null}
  <StudioAnswered
    closed={answered.closed}
    answeredBy={answered.answeredBy}
    viewerId={page.data['viewer']?.id ?? null}
    answeredAt={answered.answeredAt}
    closedAt={answered.closedAt}
  />
{:else}
  <p class="failed" role="alert">
    {StudioWording.LOAD_FAILED}
  </p>
{/if}

<style>
  .failed {
    color: var(--ink-muted);
  }
</style>
