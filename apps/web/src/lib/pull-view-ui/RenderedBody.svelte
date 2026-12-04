<script lang="ts">
  const collapsedRem = 20;

  /**
   * `cleanHtml` was sanitized on the server before it reached the page data, so it is rendered as it is.
   * This is the one place Dash puts HTML into the page.
   * Re-measures only when the body's width changes, so opening a `<details>` inside a short
   * body does not clip it behind Show all.
   */
  let { cleanHtml, label }: { cleanHtml: string; label: string } = $props();

  let body: HTMLDivElement | undefined = $state();
  let tall = $state(false);
  let expanded = $state(false);

  function measure(): void {
    if (body === undefined) {
      return;
    }
    const rem = Number.parseFloat(
      getComputedStyle(document.documentElement).fontSize,
    );
    tall = body.scrollHeight > collapsedRem * rem;
  }

  $effect(() => {
    void cleanHtml;
    measure();
    if (body === undefined) {
      return undefined;
    }
    let measuredWidth: number | undefined;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width === measuredWidth) {
        return;
      }
      measuredWidth = width;
      measure();
    });
    observer.observe(body);
    return () => observer.disconnect();
  });
</script>

<div class="rendered">
  <div
    class="body"
    class:clamped={tall && !expanded}
    bind:this={body}
    onloadcapture={measure}
  >
    {@html cleanHtml}
  </div>
  {#if tall}
    <button
      type="button"
      class="toggle"
      aria-expanded={expanded}
      onclick={() => (expanded = !expanded)}
    >
      {expanded ? 'Show less' : 'Show all'}<span class="visually-hidden">
        of {label}
      </span>
    </button>
  {/if}
</div>

<style>
  .rendered {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
  }

  .body {
    position: relative;
    min-width: 0;
    overflow-wrap: anywhere;
    line-height: var(--line-height-body);
  }

  .body.clamped {
    max-height: 20rem;
    overflow: hidden;
  }

  .body.clamped::after {
    content: '';
    position: absolute;
    inset: auto 0 0;
    height: 4rem;
    background: linear-gradient(transparent, var(--surface));
    pointer-events: none;
  }

  .toggle {
    justify-self: start;
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-divider) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-sm);
    cursor: pointer;
  }

  .body > :global(:first-child) {
    margin-top: 0;
  }

  .body > :global(:last-child) {
    margin-bottom: 0;
  }

  .body :global(p),
  .body :global(ul),
  .body :global(ol),
  .body :global(blockquote),
  .body :global(pre),
  .body :global(details),
  .body :global(table),
  .body :global(div) {
    margin: var(--space-2) 0;
  }

  .body :global(h1),
  .body :global(h2),
  .body :global(h3),
  .body :global(h4),
  .body :global(h5),
  .body :global(h6) {
    margin: var(--space-3) 0 var(--space-2);
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-tight);
  }

  .body :global(h1),
  .body :global(h2) {
    font-size: var(--font-size-xl);
  }

  .body :global(ul),
  .body :global(ol) {
    padding-inline-start: var(--space-5);
  }

  .body :global(ul.contains-task-list) {
    padding-inline-start: var(--space-4);
    list-style: none;
  }

  .body :global(li > ul),
  .body :global(li > ol) {
    margin: var(--space-1) 0;
  }

  .body :global(a) {
    color: var(--ink);
    text-decoration: underline;
  }

  .body :global(a:not([href])) {
    text-decoration: none;
  }

  .body :global(img) {
    max-width: 100%;
    height: auto;
  }

  .body :global(code),
  .body :global(kbd) {
    padding: 0 var(--space-1);
    border-radius: var(--space-1);
    background: var(--faint);
    font-family: var(--font-mono);
    font-size: 0.9em;
    overflow-wrap: anywhere;
  }

  .body :global(pre) {
    max-width: 100%;
    padding: var(--space-3);
    overflow-x: auto;
    border-radius: var(--radius-control);
    background: var(--faint);
  }

  .body :global(pre code) {
    padding: 0;
    background: none;
    overflow-wrap: normal;
    white-space: pre;
  }

  .body :global(blockquote) {
    padding-inline-start: var(--space-3);
    border-inline-start: var(--space-1) solid var(--line-divider);
    color: var(--ink-muted);
  }

  .body :global(table) {
    display: block;
    width: max-content;
    max-width: 100%;
    overflow-x: auto;
    border-collapse: collapse;
  }

  .body :global(th),
  .body :global(td) {
    padding: var(--space-1) var(--space-3);
    border: var(--border-divider) solid var(--line-divider);
    text-align: start;
    overflow-wrap: normal;
    white-space: nowrap;
  }

  .body :global(td code),
  .body :global(th code) {
    overflow-wrap: normal;
  }

  .body :global(dt) {
    font-weight: var(--font-weight-semibold);
  }

  .body :global(dd) {
    margin-inline-start: var(--space-4);
  }

  .body :global(th) {
    background: var(--faint);
    font-weight: var(--font-weight-semibold);
  }

  .body :global(hr) {
    border: 0;
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .body :global(details) {
    padding: var(--space-1) var(--space-3);
    border: var(--border-divider) solid var(--line-divider);
    border-radius: var(--radius-control);
  }

  .body :global(summary) {
    min-height: var(--touch-target);
    display: flex;
    align-items: center;
    cursor: pointer;
    font-weight: var(--font-weight-medium);
  }

  .body :global(.markdown-alert) {
    padding: var(--space-2) var(--space-3);
    border-inline-start: var(--space-1) solid var(--ink-muted);
    background: var(--faint);
  }

  .body :global(.markdown-alert-title) {
    margin: 0 0 var(--space-1);
    font-weight: var(--font-weight-semibold);
  }

  .body :global(.markdown-alert-tip) {
    border-inline-start-color: var(--ok);
  }

  .body :global(.markdown-alert-warning),
  .body :global(.markdown-alert-important) {
    border-inline-start-color: var(--warn);
  }

  .body :global(.markdown-alert-caution) {
    border-inline-start-color: var(--bad);
  }
</style>
