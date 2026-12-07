<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { untrack } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { ArtifactProposals } from '#lib/artifacts/artifact-proposals.ts';
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
  import { ArtifactSheetWording } from '#lib/artifacts/artifact-sheet-wording.ts';
  import ArtifactFrame from '#lib/artifacts-ui/ArtifactFrame.svelte';
  import ArtifactSheetChoices from '#lib/artifacts-ui/ArtifactSheetChoices.svelte';
  import ArtifactSheetTabs from '#lib/artifacts-ui/ArtifactSheetTabs.svelte';
  import type { NeedsYouAskArtifact } from '#lib/needs-you/needs-you-ask-contracts.ts';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import NeedsYouItemMark from '#lib/needs-you-ui/NeedsYouItemMark.svelte';
  import type { QuestionClosingLine } from '#lib/questions/answering/closing/question-closing-wording.ts';
  import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import ContextBody from '#lib/questions-ui/ContextBody.svelte';
  import QuestionAnswerBar from '#lib/questions-ui/QuestionAnswerBar.svelte';

  /** The live artifact of one question in a compact container, with Dash's answer controls pinned under it. On a desktop screen it is a drawer from the bottom-left corner over a scrim; below 40rem it is the whole screen. The artifact can only propose: a pick or a note it sends fills in the controls, and the person presses Send. A new version of the artifact reloads the frame where it is. */
  let {
    card,
    draft,
    closing,
    artifact,
    initialVariantKey,
    position,
    total,
    studioHref,
    onBack,
    onClose,
    onSend,
    onLater,
  }: {
    card: OpenQuestion;
    draft: QuestionDraft;
    closing: QuestionClosingLine | null;
    artifact: NeedsYouAskArtifact;
    initialVariantKey: string;
    /** Where the question sits among the open ones, from 0. */
    position: number;
    total: number;
    studioHref: string;
    onBack: () => void;
    onClose: () => void;
    onSend: () => void;
    onLater: () => void;
  } = $props();

  const phone = new MediaQuery('width < 40rem', false);
  const panelId = $props.id();

  let chosenKey = $state(untrack(() => initialVariantKey));
  let shownVersion = $state(untrack(() => artifact.version));
  let updatedTo = $state<number | null>(null);
  let proposal = $state<'pick' | 'note' | null>(null);
  let contextOpen = $state(false);
  let contextOverflows = $state(false);
  let context = $state<HTMLElement | null>(null);

  let variant = $derived(
    artifact.variants.find((candidate) => candidate.key === chosenKey) ??
      artifact.variants[0],
  );
  let agent = $derived(QuestionWording.agent(card));
  let chips = $derived(
    QuestionWording.chips(card).filter(
      (chip) => chip.key === 'repository' || chip.key === 'ticket',
    ),
  );
  let mode = $derived(ArtifactSheetWording.mode(card.ask));
  let locked = $derived(closing !== null || draft.sendState !== 'idle');
  let heading = $derived(card.ask.questions[0]?.question ?? '');

  $effect(() => {
    const version = artifact.version;
    if (version === untrack(() => shownVersion)) return;
    shownVersion = version;
    updatedTo = version;
  });

  $effect(() => {
    void card.ask.context;
    void contextOpen;
    if (context === null) return;
    contextOverflows = context.scrollHeight > context.clientHeight + 1;
  });

  function propose(kind: 'pick' | 'note', apply: () => boolean): void {
    if (locked) return;
    if (apply()) proposal = kind;
  }

  function onSelect(optionLabel: string): void {
    propose('pick', () =>
      ArtifactProposals.pick({ ask: card.ask, draft, optionLabel }),
    );
  }

  function onComment(text: string): void {
    propose('note', () => {
      ArtifactProposals.note({ draft, text });
      return true;
    });
  }
</script>

<Dialog.Root
  open={true}
  onOpenChange={(open) => {
    if (!open) onClose();
  }}
>
  <Dialog.Portal>
    <Dialog.Overlay>
      {#snippet child({ props })}
        <div {...props} class="scrim"></div>
      {/snippet}
    </Dialog.Overlay>
    <Dialog.Content>
      {#snippet child({ props })}
        <div {...props} class="sheet" data-part="artifact-sheet">
          <Dialog.Title>
            {#snippet child({ props: titleProps })}
              <h2 {...titleProps} class="visually-hidden">
                {ArtifactSheetWording.title(card.ask)}
              </h2>
            {/snippet}
          </Dialog.Title>

          <div class="bar">
            <button
              type="button"
              class="control"
              aria-label={ArtifactSheetWording.BACK_LABEL}
              onclick={onBack}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>
            <span class="counter" aria-live="polite">
              {ArtifactSheetWording.position({ position, total })}
            </span>
            <span class="spacer"></span>
            {#if phone.current}
              <button
                type="button"
                class="text-control"
                aria-expanded={contextOpen}
                onclick={() => (contextOpen = !contextOpen)}
              >
                {contextOpen
                  ? ArtifactSheetWording.HIDE_CONTEXT
                  : ArtifactSheetWording.SHOW_CONTEXT}
              </button>
            {:else}
              <a class="text-control" href={studioHref}>
                {ArtifactSheetWording.STUDIO}
              </a>
            {/if}
            <Dialog.Close>
              {#snippet child({ props: closeProps })}
                <button
                  {...closeProps}
                  type="button"
                  class="control"
                  aria-label={ArtifactSheetWording.CLOSE}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              {/snippet}
            </Dialog.Close>
          </div>

          <div class="scroll">
            <header class="asker" data-part="sheet-header">
              <div class="who">
                <NeedsYouItemMark item={card.item} size={24} />
                <span class="agent">{agent}</span>
                {#each chips as chip (chip.key)}
                  <span
                    class="chip"
                    data-part="question-chip"
                    data-kind={chip.key}
                  >
                    {chip.label}
                  </span>
                {/each}
              </div>
              <span
                class="mode"
                data-part="sheet-mode"
                data-mode={mode.toLowerCase()}
              >
                {mode}
              </span>
              <p class="question">{heading}</p>
              {#if !phone.current || contextOpen}
                <div
                  class="context"
                  class:collapsed={!phone.current && !contextOpen}
                  bind:this={context}
                >
                  <ContextBody source={card.ask.context} plain />
                </div>
                {#if !phone.current && (contextOverflows || contextOpen)}
                  <button
                    type="button"
                    class="more"
                    aria-expanded={contextOpen}
                    onclick={() => (contextOpen = !contextOpen)}
                  >
                    {contextOpen
                      ? ArtifactSheetWording.LESS
                      : ArtifactSheetWording.MORE}
                  </button>
                {/if}
              {/if}
            </header>
          </div>

          <div class="stage">
            {#if artifact.variants.length > 1}
              <ArtifactSheetTabs
                variants={artifact.variants}
                selected={variant?.key ?? ''}
                {panelId}
                onselect={(key) => (chosenKey = key)}
              />
            {/if}
            <p class="label" data-part="sheet-frame-label">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="4" y="10" width="16" height="11" rx="2" />
                <path d="M8 10V7a4 4 0 0 1 8 0v3" />
              </svg>
              <span>{ArtifactSheetWording.frameLabel(artifact)}</span>
              <span class="width">{ArtifactSheetWording.WIDTH}</span>
            </p>
            <div
              class="frame"
              id={panelId}
              role="tabpanel"
              aria-label={variant?.label}
            >
              {#if variant !== undefined && artifact.versionId === undefined}
                <p class="missing" data-part="sheet-frame-missing">
                  {ArtifactsWording.THUMBNAIL_MISSING}
                </p>
              {:else if variant !== undefined && artifact.versionId !== undefined}
                {@const versionId = artifact.versionId}
                {#key `${versionId}:${variant.key}`}
                  <ArtifactFrame
                    {versionId}
                    variantKey={variant.key}
                    title={`${artifact.title}, ${variant.label}`}
                    width={420}
                    fill
                    onselect={onSelect}
                    oncomment={onComment}
                    onescape={onClose}
                  />
                {/key}
              {/if}
            </div>
            <div class="notices" role="status">
              {#if updatedTo !== null}
                <p class="notice" data-part="sheet-updated">
                  {ArtifactSheetWording.updated(updatedTo)}
                </p>
              {/if}
              {#if proposal === 'pick'}
                <p class="notice" data-part="sheet-proposal">
                  {ArtifactSheetWording.proposedPick(agent)}
                </p>
              {:else if proposal === 'note'}
                <p class="notice" data-part="sheet-proposal">
                  {ArtifactSheetWording.proposedNote(agent)}
                </p>
              {/if}
            </div>
          </div>

          <div class="controls" data-part="sheet-controls">
            <div class="choices">
              <ArtifactSheetChoices
                ask={card.ask}
                {draft}
                {locked}
                onchange={() => (proposal = null)}
              />
            </div>
            <QuestionAnswerBar {agent} {draft} {closing} {onSend} {onLater} />
          </div>
        </div>
      {/snippet}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: var(--z-scrim);
    background: var(--scrim);
  }

  .sheet {
    position: fixed;
    inset: 12px auto 12px 12px;
    z-index: var(--z-popover);
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    width: min(26.25rem, calc(100% - 24px));
    overflow: hidden;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    background: var(--surface);
    box-shadow: var(--shadow-float);
  }

  .bar {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-2);
    border-bottom: var(--border-divider) solid var(--line-divider);
  }

  .spacer {
    flex: 1 1 auto;
  }

  .control {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: var(--touch-target);
    height: var(--touch-target);
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    cursor: pointer;
  }

  .control:hover {
    background: var(--faint);
  }

  .control svg {
    width: 1rem;
    height: 1rem;
    fill: none;
    stroke: var(--ink);
    stroke-width: 2;
  }

  .counter {
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .text-control {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    text-decoration: none;
    cursor: pointer;
  }

  .text-control:hover {
    background: var(--faint);
  }

  .scroll {
    min-height: 0;
    max-height: 40dvh;
    overflow-y: auto;
    grid-row: 2;
  }

  .asker {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
  }

  .who {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    font-size: var(--font-size-xs);
  }

  .agent {
    font-family: var(--font-mono);
    font-weight: var(--font-weight-medium);
  }

  .chip {
    padding: 1px var(--space-2);
    border: var(--border-hairline) solid transparent;
    border-radius: var(--radius-pill);
    background: var(--faint);
    overflow-wrap: anywhere;
  }

  .chip[data-kind='repository'] {
    font-family: var(--font-mono);
  }

  .mode {
    padding: 2px var(--space-2);
    border: var(--border-hairline) solid transparent;
    border-radius: var(--radius-pill);
    background: var(--mark);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
  }

  .mode[data-mode='comment'] {
    border-style: dashed;
    border-color: var(--ink-muted);
    background: transparent;
  }

  .question {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-tight);
    overflow-wrap: anywhere;
  }

  .context {
    min-width: 0;
    color: var(--ink-muted);
  }

  .context.collapsed {
    max-height: 2lh;
    overflow: hidden;
  }

  .more {
    min-height: var(--touch-target);
    padding: 0 var(--space-2);
    border: 0;
    background: none;
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }

  .stage {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    grid-row: 3;
    min-height: 0;
    padding: var(--space-1) 0 0;
  }

  .label {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-4);
    font-family: var(--font-mono);
    font-size: var(--font-size-2xs);
    color: var(--ink-muted);
  }

  .label svg {
    flex: none;
    width: 0.75rem;
    height: 0.75rem;
    fill: none;
    stroke: currentcolor;
    stroke-width: 2;
  }

  .width {
    margin-left: auto;
  }

  .frame {
    flex: 1 1 auto;
    min-height: 8rem;
    border-block: var(--border-hairline) dashed var(--line);
    background: var(--bg);
  }

  .missing {
    padding: var(--space-4);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .notices {
    display: flex;
    flex-direction: column;
    padding: 0 var(--space-4);
  }

  .notice {
    padding: var(--space-1) 0;
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .controls {
    display: flex;
    flex-direction: column;
    grid-row: 4;
    min-height: 0;
    max-height: 45dvh;
  }

  .choices {
    min-height: 0;
    padding: var(--space-2) var(--space-4) 0;
    overflow-y: auto;
  }

  @media (width < 40rem) {
    .sheet {
      inset: 0;
      width: 100%;
      height: 100dvh;
      border: 0;
      border-radius: 0;
    }

    .bar {
      padding-top: calc(var(--space-1) + env(safe-area-inset-top));
    }

    .scroll {
      max-height: 30dvh;
    }
  }
</style>
