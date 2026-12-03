<script lang="ts">
  import { getCheckInspector } from '#lib/github-feed/check-modal/check-inspector.ts';
  import type { FeedRow } from '#lib/github-feed/feed-rows.ts';
  import { RelativeTime } from '#lib/github-feed/relative-time.ts';
  import PersonAvatar from '#lib/people-ui/PersonAvatar.svelte';
  import SnoozePicker from '#lib/review-queue-ui/SnoozePicker.svelte';
  import { SwipeToSnooze } from '#lib/review-queue-ui/swipe-to-snooze.ts';
  import type { SnoozeOption } from '#lib/review-queue/snooze-times.ts';

  let {
    row,
    href,
    selected,
    timeZone,
    pickerOpen = $bindable(false),
    snoozeFailed,
    onSnooze,
  }: {
    row: FeedRow;
    /** The Dash pull request view the row opens. */
    href: string;
    selected: boolean;
    timeZone: string;
    pickerOpen?: boolean;
    snoozeFailed: boolean;
    onSnooze: (option: SnoozeOption) => void;
  } = $props();

  const inspector = getCheckInspector();
  let dragging = $state(false);
  let dragOffset = $state(0);
  /** Where the row rests while a swipe-opened picker is up. */
  let heldOffset = $state(0);

  const swipe = new SwipeToSnooze({
    onDrag: (offset) => {
      dragging = offset !== null;
      dragOffset = offset ?? 0;
    },
    onSnooze: (offset) => {
      heldOffset = offset;
      pickerOpen = true;
    },
  });

  let swipeOffset = $derived(
    dragging ? dragOffset : pickerOpen ? heldOffset : 0,
  );

  $effect(() => {
    if (!pickerOpen) heldOffset = 0;
  });
</script>

<li>
  <div
    class="row"
    class:selected
    class:dragging
    data-claims-touch
    {@attach swipe.attach}
    aria-current={selected ? 'true' : undefined}
    style:--swipe-x="{swipeOffset}px"
  >
    <a class="text" {href}>
      <span class="title">{row.title}</span>
      {#if row.reason}
        <span class="reason">{row.reason}</span>
      {/if}
      <span class="meta">
        <span class="context">
          {row.context}<span class="separator" aria-hidden="true">·</span>
        </span>
        {#if row.detail !== null}
          <span class="by">
            {#if row.person !== null}
              <PersonAvatar
                name={row.person.name}
                avatarUrl={row.person.avatarUrl}
                decorative
              />
            {/if}
            {row.detail}<span class="separator" aria-hidden="true">·</span>
          </span>
        {/if}
        <time datetime={row.updatedAt.toISOString()}>
          {RelativeTime.since(row.updatedAt)}
        </time>
      </span>
    </a>
    <span class="trailing">
      {#if row.badges.length > 0}
        <span class="badges">
          {#each row.badges as badge (badge.label)}
            {#if badge.action}
              {@const set = badge.action}
              <button
                type="button"
                class="pill"
                onclick={(event) =>
                  inspector.openChecks(set, event.currentTarget)}
              >
                <span class="badge {badge.tone}" data-part="status-badge">
                  {badge.label}
                </span>
                <span class="visually-hidden"> (shows the failing checks)</span>
              </button>
            {:else}
              <span class="badge {badge.tone}" data-part="status-badge">
                {badge.label}
              </span>
            {/if}
          {/each}
        </span>
      {/if}
      <span class="snooze">
        <SnoozePicker
          bind:open={pickerOpen}
          title={row.title}
          {timeZone}
          onChoose={onSnooze}
        />
      </span>
    </span>
    {#if snoozeFailed}
      <p class="failure" role="alert">
        Couldn’t snooze. It’s still here, so try again.
      </p>
    {/if}
  </div>
</li>

<style>
  li {
    overflow-x: clip;
  }

  li:not(:first-child) {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .row {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
    min-height: var(--touch-target);
    padding: var(--density-row-block) var(--density-row-inline);
    color: var(--ink);
    touch-action: pan-y;
    transform: translateX(var(--swipe-x, 0));
  }

  @media (prefers-reduced-motion: no-preference) {
    .row:not(.dragging) {
      transition: transform 0.2s ease;
    }
  }

  .row:hover {
    background: var(--faint);
  }

  .row.selected {
    background: var(--faint);
    outline: 2px solid var(--focus-ring);
    outline-offset: -2px;
  }

  .text {
    display: grid;
    flex: 1 1 14rem;
    gap: 2px;
    min-width: 0;
    color: var(--ink);
    text-decoration: none;
  }

  .text::after {
    content: '';
    position: absolute;
    inset: 0;
  }

  .text:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: -2px;
  }

  .row:hover .title {
    text-decoration: underline;
  }

  .title {
    overflow-wrap: anywhere;
    font-weight: var(--font-weight-medium);
  }

  .reason {
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--space-1);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .by {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }

  .context {
    overflow-wrap: anywhere;
    font-family: var(--font-mono);
  }

  .separator {
    margin-left: var(--space-1);
    font-family: var(--font-body);
    white-space: nowrap;
  }

  .trailing {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: flex-end;
    justify-content: flex-end;
    gap: var(--space-1);
    min-width: 0;
    max-width: 100%;
    margin-inline-start: auto;
    pointer-events: none;
  }

  .badges {
    display: flex;
    flex: 0 1 auto;
    justify-content: flex-end;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    pointer-events: none;
  }

  .snooze {
    flex: none;
    pointer-events: auto;
  }

  .failure {
    position: relative;
    z-index: 1;
    flex: 1 0 100%;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    background: var(--bad-surface);
    color: var(--bad);
    font-size: var(--font-size-sm);
  }

  .pill {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
    pointer-events: auto;
  }

  .pill:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  .pill:hover .badge {
    text-decoration: underline;
  }

  .badge {
    padding: 2px var(--space-2);
    border-radius: var(--radius-pill);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
    white-space: nowrap;
    border: var(
      --status-badge-border,
      var(--border-hairline) solid var(--line)
    );
  }

  .badge.ok {
    background: var(--status-badge-bg, var(--ok-surface));
    color: var(--ok);
  }

  .badge.warn {
    background: var(--status-badge-bg, var(--warn-surface));
    color: var(--warn);
  }

  .badge.bad {
    background: var(--status-badge-bg, var(--bad-surface));
    color: var(--bad);
  }

  .badge.neutral {
    background: var(--status-badge-bg, var(--surface));
    color: var(--ink-muted);
  }
</style>
