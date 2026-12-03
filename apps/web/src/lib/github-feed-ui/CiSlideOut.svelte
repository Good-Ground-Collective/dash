<script lang="ts">
  import { Dialog } from 'bits-ui';
  import type {
    CiPanel,
    CiRow,
    FailingCheckSet,
  } from '#lib/github-feed/ci-types.ts';

  let {
    panel,
    onClose,
    onOpenChecks,
  }: {
    panel: CiPanel;
    onClose: () => void;
    onOpenChecks: (set: FailingCheckSet, trigger: HTMLElement) => void;
  } = $props();

  function checksOf(row: CiRow): FailingCheckSet | null {
    if (row.failingChecks) return row.failingChecks;
    if (row.failingCheck)
      return { checks: [row.failingCheck], repoPanel: null };
    return null;
  }

  let isEmpty = $derived(
    panel.groups.every((group) => group.rows.length === 0),
  );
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
        <div {...props} class="sheet">
          <header>
            <div class="heading">
              <Dialog.Title>
                {#snippet child({ props: titleProps })}
                  <h2 {...titleProps}>{panel.title}</h2>
                {/snippet}
              </Dialog.Title>
              <Dialog.Description>
                {#snippet child({ props: descriptionProps })}
                  <p {...descriptionProps} class="meta">{panel.meta}</p>
                {/snippet}
              </Dialog.Description>
            </div>
            <Dialog.Close>
              {#snippet child({ props: closeProps })}
                <button {...closeProps} type="button" class="close">
                  <span class="visually-hidden">Close</span>
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    aria-hidden="true"
                  >
                    <path d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </button>
              {/snippet}
            </Dialog.Close>
          </header>

          <div class="body">
            {#if isEmpty && panel.empty !== null}
              <p class="empty">{panel.empty}</p>
            {/if}
            {#each panel.groups as group, index (index)}
              {#if group.rows.length > 0}
                {#if group.heading !== null}
                  <h3>{group.heading}</h3>
                {/if}
                <ul>
                  {#each group.rows as row (row.id)}
                    {@const set = checksOf(row)}
                    <li>
                      {#snippet content()}
                        <span class="text">
                          <span class="title">{row.title}</span>
                          <span class="detail">
                            <span class="context">{row.context}</span>
                            {#if row.detail !== null}
                              <span aria-hidden="true">·</span>
                              <span>{row.detail}</span>
                            {/if}
                          </span>
                          {#if row.badges.length > 0}
                            <span class="badges">
                              {#each row.badges as badge (badge.label)}
                                <span
                                  class="badge {badge.tone}"
                                  data-part="status-badge"
                                >
                                  {badge.label}
                                </span>
                              {/each}
                            </span>
                          {/if}
                        </span>
                      {/snippet}
                      {#if set !== null}
                        <button
                          class="row-action"
                          type="button"
                          onclick={(event) =>
                            onOpenChecks(set, event.currentTarget)}
                        >
                          {@render content()}
                          <span class="details" aria-hidden="true">
                            Details
                          </span>
                        </button>
                      {:else}
                        <div class="row-static">{@render content()}</div>
                      {/if}
                      <a
                        class="open"
                        class:sole={set === null}
                        href={row.href}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="Open {row.title} on GitHub"
                      >
                        Open ↗
                      </a>
                    </li>
                  {/each}
                </ul>
              {/if}
            {/each}
          </div>

          <footer>{panel.note}</footer>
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
    inset: 0 0 0 auto;
    z-index: var(--z-popover);
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    width: min(28rem, 100%);
    background: var(--surface);
    border-left: var(--border-hairline) solid var(--line);
    box-shadow: var(--shadow-float);
  }

  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-5);
    border-bottom: var(--border-divider) solid var(--line-divider);
  }

  .heading {
    min-width: 0;
  }

  h2 {
    overflow-wrap: anywhere;
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-tight);
  }

  .meta {
    overflow-wrap: anywhere;
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .close {
    display: grid;
    flex: none;
    place-items: center;
    width: var(--touch-target);
    height: var(--touch-target);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    color: var(--ink);
    cursor: pointer;
  }

  .close:hover {
    background: var(--faint);
  }

  .body {
    overflow-y: auto;
    min-height: 0;
  }

  h3 {
    padding: var(--space-3) var(--space-5) var(--space-1);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    color: var(--ink-muted);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .empty {
    padding: var(--space-4) var(--space-5);
    color: var(--ink-muted);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-5);
    border-bottom: var(--border-divider) solid var(--line-divider);
  }

  .text {
    display: grid;
    flex: 1 1 auto;
    gap: 2px;
    min-width: 0;
  }

  .row-action {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    min-height: var(--touch-target);
    padding: var(--space-1) var(--space-2);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .row-action:hover {
    background: var(--faint);
  }

  .row-action:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  .row-static {
    display: flex;
    flex: 1 1 auto;
    min-width: 0;
  }

  .details {
    display: inline-flex;
    flex: none;
    align-items: center;
    min-height: var(--touch-target);
    margin-left: auto;
    padding: 0 var(--space-3);
    border-radius: var(--radius-control);
    background: var(--ink);
    color: var(--surface);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
  }

  .title {
    overflow-wrap: anywhere;
    font-weight: var(--font-weight-medium);
  }

  .detail {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--space-1);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .context {
    overflow-wrap: anywhere;
    font-family: var(--font-mono);
  }

  .badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
  }

  .badge {
    padding: 2px var(--space-2);
    border-radius: var(--radius-pill);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
    white-space: nowrap;
    border: var(--status-badge-border, none);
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
    background: var(--status-badge-bg, var(--faint));
    color: var(--ink-muted);
  }

  .open {
    display: inline-flex;
    flex: none;
    align-items: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-2);
    border-radius: var(--radius-control);
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .open.sole {
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    color: var(--ink);
    font-weight: var(--font-weight-medium);
    text-decoration: none;
  }

  .open:hover {
    background: var(--faint);
    color: var(--ink);
  }

  footer {
    padding: var(--space-3) var(--space-5);
    border-top: var(--border-divider) solid var(--line-divider);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  @media (width < 40rem) {
    .sheet {
      width: 100%;
      height: 100dvh;
      border-left: 0;
    }

    header,
    li,
    footer,
    .empty {
      padding-inline: var(--space-4);
    }

    h3 {
      padding-inline: var(--space-4);
    }
  }
</style>
