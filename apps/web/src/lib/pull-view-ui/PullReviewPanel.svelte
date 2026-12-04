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
  import PullReviewBar from './PullReviewBar.svelte';
  import ReviewDialog from './ReviewDialog.svelte';

  let { view, review }: { view: PullView; review: PullReviewStateData | null } =
    $props();

  const flow = new PullReviewFlow({
    client: HttpPullReviews.inBrowser({ baseUrl: API_BASE_URL }),
  });

  const actions = $derived(new PullReviewActions({ view, review }));

  let open = $state(false);
  let kind = $state<PullReviewKind>('approve');
  let busy = $state(false);
  let locked = $state(false);
  let error = $state<string | null>(null);
  let postedUrl = $state<string | null>(null);
  let idempotencyKey = '';
  let reloadOnClose = false;

  const action = $derived(actions.action(kind));

  const openDialog = (chosen: PullReviewKind): void => {
    kind = chosen;
    idempotencyKey = crypto.randomUUID();
    error = null;
    locked = false;
    postedUrl = null;
    reloadOnClose = false;
    open = true;
  };

  const confirm = async (body: string): Promise<void> => {
    if (busy) return;
    busy = true;
    const outcome = await flow.post({
      id: view.id,
      event: action.event,
      body: body === '' ? undefined : body,
      commitId: view.headSha,
      idempotencyKey,
    });
    busy = false;

    if (outcome.kind === 'posted') {
      open = false;
      postedUrl = outcome.url;
      await invalidateAll();
    } else if (outcome.kind === 'signed-out') {
      await goto(ReturnTo.signInFor(`${page.url.pathname}${page.url.search}`));
    } else if (outcome.kind === 'stale') {
      error = staleHeadReason;
      idempotencyKey = crypto.randomUUID();
      await invalidateAll();
    } else if (outcome.kind === 'unknown') {
      error = outcome.message;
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
    <p class="posted" role="status">
      Your review posted.
      <a href={postedUrl} target="_blank" rel="noreferrer">
        Open on GitHub<span class="visually-hidden"> (opens GitHub)</span>
      </a>
    </p>
  {/if}
</section>

<ReviewDialog
  bind:open
  title={action.confirmTitle}
  postsAs={actions.postsAs}
  bodyRequired={action.bodyRequired}
  {busy}
  {locked}
  {error}
  confirmLabel={action.label}
  onConfirm={confirm}
/>

<style>
  .review {
    display: grid;
    gap: var(--space-3);
    min-width: 0;
  }

  .posted {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
    min-height: var(--touch-target);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .posted a {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    color: var(--ink);
  }
</style>
