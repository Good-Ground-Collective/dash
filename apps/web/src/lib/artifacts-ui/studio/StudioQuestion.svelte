<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
  import { page } from '$app/state';
  import { API_BASE_URL } from '$app/env/public';
  import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
  import { HttpArtifactComments } from '#lib/api/artifact-comments/http-artifact-comments.ts';
  import { ArtifactVariantChoices } from '#lib/artifacts/artifact-variant-choices.ts';
  import { StudioCommentsSvelte } from '#lib/artifacts/studio/studio-comments.svelte.ts';
  import { StudioRoutes } from '#lib/artifacts/studio/studio-routes.ts';
  import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { NeedsYouPanelLink } from '#lib/needs-you/needs-you-panel-link.ts';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import { QuestionClosingWording } from '#lib/questions/answering/closing/question-closing-wording.ts';
  import { getQuestionClosings } from '#lib/questions/answering/closing/question-closings-context.ts';
  import { getQuestionDeck } from '#lib/questions/answering/question-deck-context.ts';
  import { getQuestionSender } from '#lib/questions/answering/sending/question-sender-context.ts';
  import { getQuestionStack } from '#lib/questions/question-stack.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import ArtifactSheet from '#lib/artifacts-ui/ArtifactSheet.svelte';
  import Studio from '#lib/artifacts-ui/studio/Studio.svelte';
  import StudioPermissionAsk from '#lib/artifacts-ui/studio/StudioPermissionAsk.svelte';

  /** One open question on its own page. On a screen wide enough to compare it is Studio; below 40rem it is the artifact sheet's phone layout, so a Studio link opened on a phone works. Both answer from the shell's drafts, and both follow the live feed: a new version reloads the frames and a new comment joins the rail, keeping the draft and what was chosen. The question the page loaded with stays on show while the live feed catches up and once it has been answered. */
  let {
    question,
    comments: initialComments,
    artifactId,
  }: {
    question: OpenQuestion;
    /** `null` when Mission Control could not send the comments. */
    comments: ArtifactComment[] | null;
    /** The artifact the link names, `null` when it names none. One the question does not carry, or that has no variants, falls back to the first artifact with variants. */
    artifactId: string | null;
  } = $props();

  const deck = getQuestionDeck();
  const closings = getQuestionClosings();
  const sender = getQuestionSender();
  const stream = getLiveEventStream();
  const phone = new MediaQuery('width < 40rem', false);
  const stack = getQuestionStack();
  const homeHref = NeedsYouPanelLink.href();
  const sentShownMs = 1500;
  const questionId = untrack(() => question.ask.questionId);

  const browserComments = HttpArtifactComments.inBrowser({
    baseUrl: API_BASE_URL,
  });
  const comments = new StudioCommentsSvelte({
    initial: untrack(() => initialComments),
    artifactIds: untrack(() =>
      (question.ask.artifacts ?? []).map(({ artifactId }) => artifactId),
    ),
    reads: browserComments,
    writes: browserComments,
  });

  let held = $state.raw(untrack(() => question));
  let now = $state(new Date());
  /** Where Back returns: the page the person came from, else Needs you on Home. */
  let backHref = $state(homeHref);
  let position = 0;
  let leavingLater = false;
  let leavingBack = false;
  /** Whether the entry before Studio is the home page, so moving on there can step back to it. */
  let cameFromHome = false;
  /** Set while the move-on steps back to the entry before Studio: the question to open on arrival, or `null` to open none. */
  let steppingBack: { questionId: string | null } | null = null;

  let live = $derived(
    deck.cards.find((candidate) => candidate.ask.questionId === questionId),
  );
  let card = $derived(live ?? held);
  let draft = $derived(deck.draftOf(card));
  let agent = $derived(QuestionWording.agent(card));
  let closed = $derived(closings.closing(questionId));
  let sentHere = $derived(
    closed === null &&
      draft.sendState === 'idle' &&
      closings.sentFromHere(questionId),
  );
  let closing = $derived(
    closed !== null
      ? QuestionClosingWording.of({
          closed: closed.state,
          reason: closed.reason,
          agent,
        })
      : draft.sendState === 'idle' && closings.sentFromHere(questionId)
        ? StudioWording.sent(agent)
        : null,
  );
  let artifact = $derived.by(() => {
    const shown = (card.ask.artifacts ?? []).filter(
      ({ variants }) => variants.length > 0,
    );
    return (
      shown.find((candidate) => candidate.artifactId === artifactId) ??
      shown[0] ??
      null
    );
  });
  let phoneRequest = $derived(
    ArtifactVariantChoices.requested({
      ask: card.ask,
      picked: (block) => draft.picked(block),
      phone: true,
      artifactId,
    }),
  );
  let phoneArtifact = $derived(
    card.ask.artifacts?.find(
      ({ artifactId }) => artifactId === phoneRequest?.artifactId,
    ) ?? null,
  );

  $effect(() => {
    if (live !== undefined) held = live;
  });

  $effect.pre(() => {
    const index = deck.cards.findIndex(
      (candidate) => candidate.ask.questionId === questionId,
    );
    if (index !== -1) position = index;
  });

  afterNavigate(({ from }) => {
    const origin = window.location.origin;
    backHref = StudioRoutes.backHref({
      from: from?.url ?? null,
      origin,
      fallback: homeHref,
    });
    const previous = StudioRoutes.backHref({
      from: from?.url ?? null,
      origin,
      fallback: '',
    });
    cameFromHome =
      page.state.returnsHome ??
      (previous !== '' && new URL(previous, origin).pathname === '/');
  });

  beforeNavigate(({ type, to, complete }) => {
    const stepped = steppingBack;
    if (stepped !== null && type === 'popstate') {
      steppingBack = null;
      const nextId = stepped.questionId;
      if (nextId !== null) {
        void complete.then(
          () => {
            stack.open({ questionId: nextId });
          },
          () => undefined,
        );
      }
      return;
    }
    const back = leavingBack;
    leavingBack = false;
    if (
      page.state.fromQuestions !== true ||
      to === null ||
      leavingLater ||
      !(type === 'popstate' || back) ||
      live === undefined ||
      closed !== null ||
      sentHere
    ) {
      return;
    }
    void complete.then(
      () => {
        stack.open({ questionId });
      },
      () => undefined,
    );
  });

  $effect(() => {
    if (!sentHere) return;
    const timer = setTimeout(moveOnAfterSend, sentShownMs);
    return () => clearTimeout(timer);
  });

  $effect(() => comments.follow(stream));

  onMount(() =>
    new ClockRefresh({
      refresh: () => {
        now = new Date();
      },
    }).start(),
  );

  /** Goes to `href`, and tells whether it got there: a navigation that another one supersedes is not a failure to report. */
  async function go(
    href: string,
    options: { replaceState: boolean; state?: App.PageState } = {
      replaceState: false,
    },
  ): Promise<boolean> {
    try {
      await goto(href, options);
      return true;
    } catch {
      return false;
    }
  }

  /** Where the move-on does not step back to the page Studio came from, it replaces the answered question's history entry, so Back never returns to a question that is no longer open. */
  const replacing = { replaceState: true };

  function moveOnAfterSend(): void {
    const stop = StudioRoutes.after({
      cards: untrack(() => deck.cards),
      sentId: questionId,
      position,
      isWaiting: (waitingId) => closings.closing(waitingId) === null,
    });

    const fromQuestions = page.state.fromQuestions === true;

    if (
      StudioRoutes.stepsBack({ stop, fromQuestions, returnsHome: cameFromHome })
    ) {
      steppingBack = {
        questionId: stop.kind === 'modal' ? stop.questionId : null,
      };
      history.back();
    } else if (stop.kind === 'studio') {
      void go(stop.href, {
        ...replacing,
        state: { fromQuestions, returnsHome: cameFromHome },
      });
    } else if (stop.kind === 'home') void go('/', replacing);
    else {
      void go('/', replacing).then((arrived) => {
        if (arrived) stack.open({ questionId: stop.questionId });
      });
    }
  }

  /** Marks the navigation about to start as Back, the only one besides the browser's own back that reopens the question. */
  function markLeavingBack(): void {
    leavingBack = true;
  }

  function leave(): void {
    markLeavingBack();
    void go(backHref);
  }

  function later(): void {
    leavingLater = true;
    void go(backHref).then(() => {
      leavingLater = false;
    });
  }

  function send(): void {
    void sender.send({ question: card, draft });
  }
</script>

<div class="page" data-layout="full" data-part="studio-page">
  {#if !card.ask.mayAnswer}
    <StudioPermissionAsk {card} {draft} {now} onLeave={leave} />
  {/if}
  <div class="desktop">
    {#if !phone.current && card.ask.mayAnswer}
      {#key artifact?.artifactId}
        <Studio
          {card}
          {draft}
          {closing}
          {artifact}
          {comments}
          {now}
          {backHref}
          onback={markLeavingBack}
          onsend={send}
          onlater={later}
        />
      {/key}
    {/if}
  </div>
  <div class="phone">
    {#if phone.current && card.ask.mayAnswer}
      {#if phoneArtifact !== null && phoneRequest !== null}
        {#key phoneArtifact.artifactId}
          <ArtifactSheet
            {card}
            {draft}
            {closing}
            artifact={phoneArtifact}
            initialVariantKey={phoneRequest.variantKey}
            position={0}
            total={Math.max(deck.cards.length, 1)}
            onBack={leave}
            onClose={leave}
            onSend={send}
            onLater={later}
          />
        {/key}
      {:else}
        <p class="none">
          {artifact === null
            ? StudioWording.PHONE_NO_ARTIFACT
            : StudioWording.PHONE_WIDE_ONLY}
          <a
            href={backHref}
            onclick={(event) => {
              if (StudioRoutes.isPlainClick(event)) markLeavingBack();
            }}
          >
            {StudioWording.backLabel(backHref)}
          </a>
        </p>
      {/if}
    {/if}
  </div>
</div>

<style>
  .page {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  .desktop {
    display: flex;
    flex: 1 1 auto;
    min-height: 0;
  }

  .phone {
    display: none;
  }

  .none {
    padding: var(--space-5) var(--space-4);
    color: var(--ink-muted);
  }

  @media (width < 40rem) {
    .desktop {
      display: none;
    }

    .phone {
      display: block;
    }
  }
</style>
