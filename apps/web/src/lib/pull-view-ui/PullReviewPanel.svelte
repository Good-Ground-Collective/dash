<script lang="ts">
  import { API_BASE_URL } from '$app/env/public';
  import { goto, invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import { HttpPullReviews } from '#lib/api/pull-reviews/pull-reviews.ts';
  import type { PullReviewStateData } from '#lib/api/pull-reviews/pull-review-contracts.ts';
  import { ReturnTo } from '#lib/auth/return-to.ts';
  import {
    type PullReviewKind,
    PullReviewActions,
    staleHeadReason,
  } from '#lib/pull-view/pull-review-actions.ts';
  import { PullReviewFlow } from '#lib/pull-view/pull-review-flow.ts';
  import type { PullView } from '#lib/pull-view/pull-view.ts';
  import PostedReview from './PostedReview.svelte';
  import PullReviewBar from './PullReviewBar.svelte';
  import ReviewDialog from './ReviewDialog.svelte';

  let { view, review }: { view: PullView; review: PullReviewStateData | null } =
    $props();

  const flow = new PullReviewFlow({
    client: HttpPullReviews.inBrowser({ baseUrl: API_BASE_URL }),
  });

  const movedMessage =
    'This pull request changed while this was open. Close this and open it again to review the latest. What you typed is kept.';

  const actions = $derived(new PullReviewActions({ view, review }));

  let open = $state(false);
  let kind = $state<PullReviewKind>('approve');
  let body = $state('');
  let busy = $state(false);
  let locked = $state(false);
  let error = $state<string | null>(null);
  let postedUrl = $state<string | null>(null);
  let seenHeadSha = $state('');
  let idempotencyKey = '';
  let replay = $state<{ body: string } | null>(null);
  let reloadOnClose = false;

  const action = $derived(actions.action(kind));
  const moved = $derived(open && view.headSha !== seenHeadSha);

  const openDialog = (chosen: PullReviewKind): void => {
    const replaying = replay !== null && seenHeadSha === view.headSha;
    if (!replaying) {
      replay = null;
      if (chosen !== kind) body = '';
      kind = chosen;
      idempotencyKey = crypto.randomUUID();
      seenHeadSha = view.headSha;
      error = null;
    }
    locked = false;
    postedUrl = null;
    reloadOnClose = false;
    open = true;
  };

  const confirm = async (typed: string): Promise<void> => {
    if (busy || moved) return;
    busy = true;
    const sent = replay?.body ?? typed;
    const outcome = await flow.post({
      id: view.id,
      event: action.event,
      body: sent.trim() === '' ? undefined : sent,
      commitId: seenHeadSha,
      idempotencyKey,
    });
    busy = false;

    if (outcome.kind === 'posted') {
      replay = null;
      body = '';
      reloadOnClose = false;
      open = false;
      postedUrl = outcome.url;
      await invalidateAll();
    } else if (outcome.kind === 'signed-out') {
      await goto(ReturnTo.signInFor(`${page.url.pathname}${page.url.search}`));
    } else if (outcome.kind === 'stale') {
      error = staleHeadReason;
      idempotencyKey = crypto.randomUUID();
      await invalidateAll();
    } else if (outcome.kind === 'pending') {
      error = outcome.message;
      replay = { body: sent };
      reloadOnClose = true;
    } else if (outcome.kind === 'unknown') {
      error = outcome.message;
      replay = null;
      locked = true;
      reloadOnClose = true;
    } else {
      error = outcome.message;
      idempotencyKey = crypto.randomUUID();
      reloadOnClose = true;
    }
  };

  $effect(() => {
    if (!open && reloadOnClose) {
      reloadOnClose = false;
      void invalidateAll();
    }
  });
</script>

<section class="review" aria-label="Review this pull request">
  <PullReviewBar actions={actions.actions} onOpen={openDialog} />
  {#if postedUrl !== null}
    <PostedReview url={postedUrl} />
  {/if}
</section>

<ReviewDialog
  bind:open
  bind:body
  title={action.confirmTitle}
  postsAs={actions.postsAs}
  bodyRequired={action.bodyRequired}
  {busy}
  locked={locked || moved}
  frozen={replay !== null}
  error={moved ? movedMessage : error}
  confirmLabel={action.label}
  onConfirm={confirm}
/>

<style>
  .review {
    display: grid;
    gap: var(--space-3);
    min-width: 0;
  }
</style>
