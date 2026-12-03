<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { untrack } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpCheckJob } from '#lib/api/check-job/check-job.ts';
  import { CheckReportsSvelte } from '#lib/github-feed/check-modal/check-reports.svelte.ts';
  import { RelativeTime } from '#lib/github-feed/relative-time.ts';
  import type { FailingCheckSet } from '#lib/github-feed/ci-types.ts';
  import { CiWording } from '#lib/github-feed/ci-wording.ts';

  let {
    checks,
    onClose,
    onShowRepository,
  }: {
    checks: FailingCheckSet;
    onClose: () => void;
    onShowRepository: () => void;
  } = $props();
  const reports = new CheckReportsSvelte({
    reads: new HttpCheckJob({ baseUrl: API_BASE_URL, fetch }),
  });
  let index = $state(0);
  let check = $derived(checks.checks[index]);
  let total = $derived(checks.checks.length);
  let report = $derived(reports.report);
  let meta = $derived(
    check === undefined
      ? ''
      : [
          check.repository,
          report?.branch ?? check.branch,
          (report?.headSha ?? check.headSha).slice(0, 7),
        ]
          .filter((part) => part !== '')
          .join(' · '),
  );
  let headline = $derived(
    report?.commitMessage ? CiWording.firstLine(report.commitMessage) : '',
  );

  function step(direction: 1 | -1): void {
    index = (index + direction + total) % total;
  }

  function keepsArrowsForItself(event: KeyboardEvent): boolean {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey)
      return true;
    return (
      event.target instanceof Element &&
      event.target.closest(
        'input, textarea, select, pre, [contenteditable]:not([contenteditable="false"])',
      ) !== null
    );
  }

  function onArrowKey(event: KeyboardEvent): void {
    if (total < 2 || event.defaultPrevented || keepsArrowsForItself(event))
      return;
    if (event.key === 'ArrowRight') step(1);
    else if (event.key === 'ArrowLeft') step(-1);
    else return;
    event.preventDefault();
  }

  $effect(() => {
    const jobId = check?.jobId ?? null;
    untrack(() => reports.show(jobId));
  });
</script>

<svelte:window onkeydown={onArrowKey} />

{#if check !== undefined}
  <Dialog.Root
    open={true}
    onOpenChange={(open) => {
      if (!open) onClose();
    }}
  >
    <Dialog.Portal>
      <Dialog.Overlay>
        {#snippet child({ props })}<div
            {...props}
            class="scrim"
          ></div>{/snippet}
      </Dialog.Overlay>
      <Dialog.Content>
        {#snippet child({ props })}
          <div {...props} class="modal">
            <header>
              <div class="heading">
                <span class="badge" data-part="status-badge">Failed</span>
                {#if total > 1}
                  <div
                    class="switcher"
                    role="group"
                    aria-label="Failing checks"
                  >
                    <button
                      type="button"
                      class="step"
                      aria-label="Previous failing check"
                      onclick={() => step(-1)}
                    >
                      ‹
                    </button>
                    <span aria-live="polite">{index + 1} of {total}</span>
                    <button
                      type="button"
                      class="step"
                      aria-label="Next failing check"
                      onclick={() => step(1)}
                    >
                      ›
                    </button>
                  </div>
                {/if}
                <Dialog.Title>
                  {#snippet child({ props: titleProps })}<h2 {...titleProps}>
                      {check.name}
                    </h2>{/snippet}
                </Dialog.Title>
                <Dialog.Description>
                  {#snippet child({ props: descriptionProps })}<p
                      {...descriptionProps}
                      class="meta"
                    >
                      {meta}
                    </p>{/snippet}
                </Dialog.Description>
                {#if headline !== ''}<p class="message">{headline}</p>{/if}
                {#if report}<p class="meta">
                    Run #{report.runNumber}{#if report.startedAt}
                      · {RelativeTime.since(new Date(report.startedAt))}{/if}
                  </p>{/if}
              </div>
              <Dialog.Close>
                {#snippet child({ props: closeProps })}<button
                    {...closeProps}
                    class="close"
                    type="button"
                    aria-label="Close"
                  >
                    ×
                  </button>{/snippet}
              </Dialog.Close>
            </header>
            <div class="body">
              {#if reports.loading}<p>Loading check details…</p>{/if}
              {#if reports.error}<p role="alert">{reports.error}</p>{/if}
              {#if check.jobId === null}<p>
                  {check.description ??
                    'Details for this check are available on GitHub.'}
                </p>{/if}
              {#if report && report.failingStep === null}<p>
                  {CiWording.withoutFailingStep(report.conclusion)}
                </p>{/if}
              {#if report}
                {#each report.steps as step (step.number)}
                  <details open={report.failingStep?.number === step.number}>
                    <summary>
                      <span>
                        {step.conclusion === 'success'
                          ? '✓'
                          : step.conclusion === 'skipped'
                            ? '–'
                            : '×'} &nbsp;{step.name}
                      </span><span>
                        {step.durationSeconds === null
                          ? ''
                          : `${step.durationSeconds}s`}
                      </span>
                    </summary>
                    {#if report.failingStep?.number === step.number}
                      {#if report.failingStep.logTail !== null}<pre>{report.failingStep.logTail.join(
                            '\n',
                          )}</pre>{/if}
                      <div class="log-footer">
                        <span>
                          {report.failingStep.logTail === null
                            ? 'The failing step’s log excerpt is unavailable.'
                            : 'Last 40 lines of the failing step'}
                        </span><a
                          href={report.jobUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Full log ↗
                        </a>
                      </div>
                    {/if}
                  </details>
                {/each}
              {/if}
            </div>
            <footer>
              {#if checks.repoPanel !== null}
                <button type="button" class="all" onclick={onShowRepository}>
                  All checks for this repo
                </button>
              {/if}
              <button disabled type="button">Re-run · later</button><a
                href={report?.runUrl ?? check.href}
                target="_blank"
                rel="noreferrer"
              >
                Open {report ? 'run' : 'check'} on GitHub ↗
              </a>
            </footer>
          </div>
        {/snippet}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
{/if}

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal-scrim);
    background: var(--scrim);
  }

  .modal {
    position: fixed;
    z-index: var(--z-modal);
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(42rem, calc(100% - 2rem));
    max-height: min(50rem, calc(100dvh - 2rem));
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-float);
  }

  header {
    display: flex;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-5);
    border-bottom: var(--border-divider) solid var(--line-divider);
  }

  .heading {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .badge {
    display: inline-block;
    padding: 2px var(--space-2);
    white-space: nowrap;
    border-radius: var(--radius-pill);
    border: var(--status-badge-border, none);
    background: var(--status-badge-bg, var(--bad-surface));
    color: var(--bad);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
  }

  .meta {
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-family: var(--font-mono);
  }

  .message {
    max-height: calc(2 * var(--line-height-body) * 1em);
    overflow: hidden;
    font-size: var(--font-size-sm);
    line-height: var(--line-height-body);
  }

  .close {
    flex: none;
    width: var(--touch-target);
    height: var(--touch-target);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font-size: 1.5rem;
    cursor: pointer;
  }

  .body {
    overflow-y: auto;
    min-width: 0;
    padding: var(--space-4) var(--space-5);
  }

  details {
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    margin-bottom: var(--space-2);
    overflow: hidden;
  }

  summary {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    cursor: pointer;
    font-weight: var(--font-weight-medium);
  }

  pre {
    max-width: 100%;
    overflow-x: auto;
    margin: 0;
    padding: var(--space-3);
    background: var(--log-background);
    color: var(--log-foreground);
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
  }

  .log-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-3);
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
  }

  a {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    color: var(--ink);
  }

  footer {
    display: flex;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-5);
    border-top: var(--border-divider) solid var(--line-divider);
  }

  footer button,
  footer a {
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    font: inherit;
    text-decoration: none;
  }

  footer button {
    border-style: dashed;
    color: var(--ink-muted);
  }

  footer button.all {
    border-style: solid;
    color: var(--ink);
    cursor: pointer;
  }

  .switcher {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: var(--space-2) 0;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
  }

  .step {
    width: var(--touch-target);
    height: var(--touch-target);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font-size: 1.5rem;
    cursor: pointer;
  }

  .step:hover {
    background: var(--faint);
  }

  @media (width < 40rem) {
    .modal {
      inset: 0;
      transform: none;
      width: 100%;
      height: 100dvh;
      max-height: none;
      border-radius: 0;
    }

    footer {
      flex-direction: column;
    }

    footer a,
    footer button {
      justify-content: center;
    }
  }
</style>
