<script lang="ts">
  import { mergeProps, Popover } from 'bits-ui';
  import { onMount, untrack } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { NeedsYouPanelLink } from '#lib/needs-you/needs-you-panel-link.ts';
  import { getNeedsYouFeed } from '#lib/needs-you/needs-you-feed-context.ts';
  import { getNeedsYouSelection } from '#lib/needs-you/selection/needs-you-selection-context.ts';
  import { getQuestionStack } from '#lib/questions/question-stack.ts';
  import { NeedsYouBubbleWording } from '#lib/shell/needs-you-bubble-wording.ts';
  import ShellIcon from '#lib/shell/ShellIcon.svelte';
  import SidebarName from '#lib/shell/sidebar/SidebarName.svelte';
  import { wideEnoughForSidebar } from '#lib/shell/wide-enough-for-sidebar.ts';
  import NeedsYouItemRow from '#lib/needs-you-ui/NeedsYouItemRow.svelte';

  let { iconOnly }: { iconOnly: boolean } = $props();

  const feed = getNeedsYouFeed();
  const selection = getNeedsYouSelection();
  const questionStack = getQuestionStack();

  let count = $derived(selection.current.count);
  let toLookAt = $derived(selection.current.toLookAt);
  let summary = $derived(
    NeedsYouBubbleWording.summary({ count, toLookAt: toLookAt.length }),
  );
  let face = $derived(
    NeedsYouBubbleWording.face({ count, toLookAt: toLookAt.length }),
  );
  let now = $state(new Date());
  let announcement = $state('');
  let announcedSummary = untrack(() => summary);
  let open = $state(false);
  let hasQuestions = $derived(selection.current.questions.length > 0);

  afterNavigate(() => {
    const requested = NeedsYouPanelLink.requested(page.url.searchParams);
    open = requested && !hasQuestions;
    const permissionAsk = NeedsYouPanelLink.permissionAsk(
      page.url.searchParams,
    );
    if (requested && hasQuestions) {
      questionStack.open(
        permissionAsk === null ? undefined : { questionId: permissionAsk },
      );
    } else questionStack.close();
  });

  function setOpen(next: boolean): void {
    if (next && hasQuestions) questionStack.open();
    else open = next;
  }

  $effect(() => {
    if (summary === announcedSummary) return;
    announcedSummary = summary;
    announcement = summary;
  });

  onMount(() =>
    new ClockRefresh({
      refresh: () => {
        now = new Date();
      },
    }).start(),
  );
</script>

<div class="needs-you">
  <p class="visually-hidden" aria-live="polite">{announcement}</p>
  <Popover.Root bind:open={() => open, setOpen}>
    <SidebarName name={NeedsYouBubbleWording.NAME} tooltip={iconOnly && !open}>
      {#snippet children(nameProps)}
        <Popover.Trigger>
          {#snippet child({ props })}
            <button
              {...mergeProps(nameProps, props)}
              class="bubble"
              data-count={count}
              aria-label={NeedsYouBubbleWording.label({
                count,
                toLookAt: toLookAt.length,
              })}
            >
              <ShellIcon name="needsYou" />
              {#if face.name === null}
                <span class="look-at sidebar-name">{face.lookAt}</span>
              {:else}
                <span class="label sidebar-name">{face.name}</span>
                <span class="count">{face.count}</span>
              {/if}
            </button>
          {/snippet}
        </Popover.Trigger>
      {/snippet}
    </SidebarName>
    <Popover.Portal>
      <Popover.Content
        side={wideEnoughForSidebar.current ? 'right' : 'top'}
        align={wideEnoughForSidebar.current ? 'end' : 'start'}
        sideOffset={8}
        collisionPadding={12}
      >
        {#snippet child({ wrapperProps, props, open })}
          {#if open}
            <div {...wrapperProps} style:z-index="var(--z-popover)">
              <div
                {...props}
                class="panel"
                aria-labelledby="needs-you-panel-title"
              >
                <h2 id="needs-you-panel-title" class="panel-title">
                  Needs you
                </h2>
                {#if count === 0 && toLookAt.length === 0}
                  <p class="empty">{NeedsYouBubbleWording.NOTHING}</p>
                {/if}
                {#if count > 0}
                  <ul class="items">
                    {#each selection.current.items as item (item.id)}
                      <NeedsYouItemRow {item} {now} where={feed.where(item)} />
                    {/each}
                  </ul>
                {/if}
                {#if toLookAt.length > 0}
                  <h3 class="group-title">
                    {NeedsYouBubbleWording.LOOK_AT_HEADING}
                  </h3>
                  <ul class="items" data-part="needs-you-to-look-at">
                    {#each toLookAt as item (item.id)}
                      <NeedsYouItemRow {item} {now} where={null} />
                    {/each}
                  </ul>
                {/if}
              </div>
            </div>
          {/if}
        {/snippet}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
</div>

<style>
  .needs-you {
    position: fixed;
    left: calc(var(--space-5) + env(safe-area-inset-left));
    bottom: calc(var(--space-5) + env(safe-area-inset-bottom));
    z-index: 20;
  }

  .bubble {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
    padding: 0 var(--space-2) 0 var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-pill);
    background: var(--surface);
    box-shadow: var(--shadow-bubble);
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-medium);
    color: var(--ink);
    white-space: nowrap;
    cursor: pointer;
  }

  .bubble:has(.look-at) {
    padding-right: var(--space-4);
  }

  .look-at {
    color: var(--ink-muted);
  }

  .count {
    display: inline-grid;
    place-items: center;
    min-width: 1.75rem;
    height: 1.75rem;
    padding: 0 var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--faint);
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .bubble:not([data-count='0']) {
    border-color: var(--warn);
  }

  .bubble:not([data-count='0']) .count {
    background: var(--warn-surface);
    color: var(--warn);
    font-weight: var(--font-weight-semibold);
  }

  .panel {
    position: relative;
    z-index: var(--z-popover);
    width: min(26rem, calc(100vw - var(--space-6)));
    max-height: min(32rem, 70dvh);
    overflow-y: auto;
    padding: var(--space-4);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-float);
  }

  .panel-title {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
  }

  .group-title {
    margin-top: var(--space-4);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    color: var(--ink-muted);
  }

  .empty {
    margin-top: var(--space-2);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .items {
    margin: var(--space-2) 0 0;
    padding: 0;
    list-style: none;
  }

  @media (width >= 73rem) {
    .needs-you {
      position: relative;
      display: flex;
      inset: auto;
      z-index: auto;
    }

    .bubble {
      gap: var(--space-3);
      width: 100%;
      padding-left: calc(var(--space-3) * 2 + 1.25rem - var(--border-hairline));
    }

    /** Placed from the borderless box around the button, because browsers round its border and would nudge the icon between the two widths. */
    .bubble :global(.shell-icon) {
      position: absolute;
      top: calc((var(--touch-target) - 1.25rem) / 2);
      left: var(--space-3);
    }

    .label {
      margin-right: auto;
    }

    :global(.shell[data-sidebar='collapsed']) .bubble {
      position: relative;
      justify-content: center;
      width: var(--touch-target);
      height: var(--touch-target);
      padding: 0;
    }

    :global(.shell[data-sidebar='collapsed']) .bubble :global(.shell-icon) {
      position: static;
    }

    :global(.shell[data-sidebar='collapsed']) .count {
      position: absolute;
      top: -0.375rem;
      right: -0.375rem;
      min-width: 1.25rem;
      height: 1.25rem;
      padding: 0 var(--space-1);
      font-size: var(--font-size-2xs);
    }

    :global(.shell[data-sidebar='collapsed'])
      .bubble:not([data-count='0'])
      .count {
      background: var(--warn);
      color: var(--surface);
    }

    :global(.shell[data-sidebar='collapsed']) .bubble[data-count='0'] .count {
      display: none;
    }

    :global(.shell[data-sidebar='collapsed']) .bubble:has(.look-at)::after {
      position: absolute;
      top: 0;
      right: 0;
      width: 0.625rem;
      height: 0.625rem;
      border: 2px solid var(--surface);
      border-radius: var(--radius-pill);
      background: var(--ink-muted);
      content: '';
    }
  }

  @media (width < 40rem) {
    .needs-you {
      left: calc(var(--space-4) + env(safe-area-inset-left));
      bottom: calc(var(--space-4) + env(safe-area-inset-bottom));
    }
  }
</style>
