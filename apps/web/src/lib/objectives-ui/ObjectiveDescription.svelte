<script lang="ts">
  import ContextBody from '#lib/questions-ui/ContextBody.svelte';

  const collapsedLines = 6;

  /** The objective's description, which is untrusted Markdown. It collapses to about six lines, and the toggle shows only when the text runs longer. */
  let { source }: { source: string } = $props();

  let body: HTMLDivElement | undefined = $state();
  let tall = $state(false);
  let clampHeight: string | undefined = $state();
  let expanded = $state(false);

  /** How many lines a block holds. A list counts each bullet as at least one line, so the gaps between bullets do not shift the count. */
  function linesIn(block: Element, lineHeight: number): number {
    const count = (item: Element): number =>
      Math.max(1, Math.round(item.getBoundingClientRect().height / lineHeight));
    if (block.tagName === 'UL' || block.tagName === 'OL') {
      return [...block.children].reduce((sum, item) => sum + count(item), 0);
    }
    return count(block);
  }

  /** The height of the first `collapsedLines` lines of text, counting the gaps ContextBody puts between blocks so they do not eat into the lines shown. A block that exactly fills the lines left shows whole, and a longer list is cut after a whole bullet. */
  function heightOfCollapsedLines(
    host: HTMLElement,
  ): { height: number; lineHeight: number } | undefined {
    const blocks = host.querySelector('[data-part="context-blocks"]');
    const lineHeight = Number.parseFloat(getComputedStyle(host).lineHeight);

    if (blocks === null || Number.isNaN(lineHeight)) {
      return undefined;
    }

    const gap = Number.parseFloat(getComputedStyle(blocks).rowGap) || 0;
    let remaining = collapsedLines;
    let height = 0;

    for (const block of blocks.children) {
      const box = block.getBoundingClientRect();
      const lines = linesIn(block, lineHeight);
      if (lines === remaining) {
        return { height: height + box.height, lineHeight };
      }
      if (lines > remaining) {
        const cutAfter = ['UL', 'OL'].includes(block.tagName)
          ? block.children[remaining - 1]
          : undefined;
        const shown =
          cutAfter === undefined
            ? remaining * lineHeight
            : cutAfter.getBoundingClientRect().bottom - box.top;
        return { height: height + shown, lineHeight };
      }
      height += box.height + gap;
      remaining -= lines;
    }

    return { height: height - gap, lineHeight };
  }

  function measure(): void {
    if (body === undefined) {
      return;
    }

    if (expanded) {
      return;
    }

    const collapsed = heightOfCollapsedLines(body);

    if (collapsed === undefined) {
      clampHeight = undefined;
      tall = body.scrollHeight > body.clientHeight + 1;
      return;
    }

    tall = body.scrollHeight > collapsed.height + 1;
    clampHeight = tall ? `${collapsed.height}px` : 'none';
  }

  $effect(() => {
    void source;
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

<section
  class="description"
  aria-label="Description"
  data-part="objective-description"
>
  <div
    class="body"
    class:clamped={!expanded}
    class:faded={tall && !expanded}
    style:--collapsed-lines={collapsedLines}
    style:--clamp-height={clampHeight}
    bind:this={body}
  >
    <ContextBody {source} plain />
  </div>
  {#if tall}
    <button
      type="button"
      class="toggle"
      aria-expanded={expanded}
      onclick={() => (expanded = !expanded)}
    >
      {expanded ? 'Show less' : 'Show more'}
    </button>
  {/if}
</section>

<style>
  .description {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
  }

  .body {
    position: relative;
    min-width: 0;
    font-size: var(--font-size-sm);
    line-height: var(--line-height-body);
    overflow-wrap: anywhere;
  }

  .body.clamped {
    max-height: var(--clamp-height, calc(var(--collapsed-lines) * 1lh));
    overflow: hidden;
  }

  .body.faded::after {
    content: '';
    position: absolute;
    inset: auto 0 0;
    height: 2lh;
    background: linear-gradient(transparent, var(--bg));
    pointer-events: none;
  }

  .toggle {
    justify-self: start;
    min-height: var(--touch-target);
    padding: 0;
    border: 0;
    background: transparent;
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    color: var(--ink);
    text-decoration: underline;
    cursor: pointer;
  }
</style>
