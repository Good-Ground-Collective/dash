import { vi } from 'vitest';
import { z } from 'zod';

import { FramedDocument } from '#src/serving/services/frame-bridge/__tests__/support/framed-document.ts';
import { FileFrameTextAnchors } from '#src/serving/services/frame-text-anchors/file-frame-text-anchors.ts';
import { MarkdownItMarkdownRenderer } from '#src/serving/services/markdown-rendering/markdown-it-markdown-renderer.ts';

const nonce = 'frame-nonce-1234';

interface TextAnchor {
  quote: string;
  prefix: string;
  suffix: string;
  sourceLines: { start: number; end: number };
}

const settleMs = 200;
const reportTimeoutMs = 5000;

/** A place in the page's text: the first element `selector` finds, and a character offset into its first text node. */
export interface TextPoint {
  selector: string;
  offset: number;
}

/** A reading page, rendered by the origin's own Markdown converter, with the text anchor script in it as the document wrapper installs it, driven the way a person selecting text and Dash's parent page drive it. */
export class TextAnchorsSession {
  readonly framed = new FramedDocument({ nonce });

  constructor() {
    this.show(TextAnchorsSession.DEFAULT_MARKDOWN);
  }

  /** Renders `markdown` as the reading page and installs the script over it. */
  show(markdown: string): void {
    const rendered = new MarkdownItMarkdownRenderer().render({
      markdown,
      sourceLines: true,
    });
    this.framed.setBody(
      `<main class="dash-prose dash-reading">${rendered.html}</main>`,
    );
    this.framed.run(new FileFrameTextAnchors().script({ nonce }));
  }

  /** Replaces the page's content without installing the script again, as a newer version of the same frame would not. */
  replaceContent(markdown: string): void {
    const rendered = new MarkdownItMarkdownRenderer().render({
      markdown,
      sourceLines: true,
    });
    this.framed.run(
      `document.querySelector('main').innerHTML = ${JSON.stringify(rendered.html)}`,
    );
  }

  /** Selects from `from` to `to`, as a person dragging or the phone's handles would, and waits for the script to report it; `reports: false` says it will not, so the wait is a fixed pause instead. */
  async select(props: {
    from: TextPoint;
    to: TextPoint;
    reports?: boolean | undefined;
  }): Promise<void> {
    const before = this.selectionMessages().length;
    this.framed.run(`(() => {
      const at = (point) => {
        const element = document.querySelector(point.selector);
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        return walker.nextNode();
      };
      const range = document.createRange();
      const from = ${JSON.stringify(props.from)};
      const to = ${JSON.stringify(props.to)};
      range.setStart(at(from), from.offset);
      range.setEnd(at(to), to.offset);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    })()`);
    await this.awaitReport({ before, reports: props.reports ?? true });
  }

  /** Selects text of one element, with `from` and `to` as offsets into the element's first text node. */
  async selectWithin(props: {
    selector: string;
    from: number;
    to: number;
    reports?: boolean | undefined;
  }): Promise<void> {
    await this.select({
      from: { selector: props.selector, offset: props.from },
      to: { selector: props.selector, offset: props.to },
      reports: props.reports,
    });
  }

  async collapseSelection(): Promise<void> {
    const before = this.selectionMessages().length;
    this.framed.run(`(() => {
      window.getSelection().removeAllRanges();
      document.dispatchEvent(new Event('selectionchange'));
    })()`);
    await this.awaitReport({ before, reports: true });
  }

  /** What the script has posted about the selection, oldest first. */
  selectionMessages() {
    return this.framed.posted.filter(({ type }) =>
      ['text-selected', 'text-selection-cleared'].includes(type),
    );
  }

  /** The anchor of the last selection the script reported, which fails the test when it reported none. */
  lastAnchor() {
    const message = this.selectionMessages().at(-1);
    if (message?.textAnchor === undefined) {
      throw new Error('No passage was reported as selected.');
    }
    return message.textAnchor;
  }

  /** Selects text of one element and returns the anchor the script reported for it. */
  async selectedAnchor(props: { selector: string; from: number; to: number }) {
    await this.selectWithin(props);
    return this.lastAnchor();
  }

  /** Has every range the script lays out from now on note the paragraph it starts in, as a browser's layout would put marks there. */
  recordMarkedParagraphs(): void {
    this.framed.run(
      `window.markedParagraphs = []; Range.prototype.getClientRects = function () { window.markedParagraphs.push(this.startContainer.parentElement.closest('p').textContent); return []; }`,
    );
  }

  /** Has every range lay out as one box whose top is `window.markedTop`, as a browser's layout would, so a test can move the passage by changing that number. */
  stubMarkedBoxes(): void {
    this.framed.run(
      `window.markedTop = 100; Range.prototype.getClientRects = function () { return [{ left: 10, right: 110, top: window.markedTop, bottom: window.markedTop + 20, width: 100, height: 20 }]; }`,
    );
  }

  /** Moves the stubbed box to `top` and tells the script the page scrolled. */
  scrollMarkedBoxesTo(top: number): void {
    this.framed.run(
      `window.markedTop = ${top}; window.dispatchEvent(new Event('scroll'))`,
    );
  }

  /** The boxes of the badges numbered `numbers`, each as a square of one badge diameter centred where the badge is laid out. */
  pinBoxes(numbers: number[]): {
    left: number;
    top: number;
    right: number;
    bottom: number;
  }[] {
    const found = this.framed.run(`(() => {
      const pins = Array.from(document.querySelector('dash-text-overlay').shadowRoot.querySelectorAll('.pin'));
      return ${JSON.stringify(numbers)}.map((number) => {
        const pin = pins.find((candidate) => candidate.textContent === String(number));
        const x = parseFloat(pin.style.left);
        const y = parseFloat(pin.style.top);
        return { left: x - 11, top: y - 11, right: x + 11, bottom: y + 11 };
      });
    })()`);
    return z
      .array(
        z.object({
          left: z.number(),
          top: z.number(),
          right: z.number(),
          bottom: z.number(),
        }),
      )
      .parse(found);
  }

  /** The display style of the badge numbered `number`. */
  pinDisplay(number: number): string {
    return z
      .string()
      .parse(
        this.framed.run(
          `Array.from(document.querySelector('dash-text-overlay').shadowRoot.querySelectorAll('.pin')).find((pin) => pin.textContent === ${JSON.stringify(String(number))}).style.display`,
        ),
      );
  }

  /** The paragraphs the script laid out marks in since `recordMarkedParagraphs`, each once. */
  markedParagraphs(): string[] {
    const found = this.framed.run(
      'Array.from(new Set(window.markedParagraphs))',
    );
    return z.array(z.string()).parse(found);
  }

  /** Asks the script to mark `pins` and returns which numbers it says it attached and detached. */
  async resolved(
    pins: { number: number; textAnchor: Partial<TextAnchor> | null }[],
  ): Promise<{ attached: number[]; detached: number[] }> {
    this.framed.receive({
      data: { type: 'text-pins', pins },
      fromParent: true,
    });
    await this.framed.settled();
    const message = this.framed.posted
      .filter(({ type }) => type === 'text-pins-resolved')
      .at(-1);
    return {
      attached: message?.attached ?? [],
      detached: message?.detached ?? [],
    };
  }

  pinNumbers(): string[] {
    return z
      .array(z.string())
      .parse(
        this.framed.run(
          `Array.from(document.querySelector('dash-text-overlay').shadowRoot.querySelectorAll('.pin')).map((pin) => pin.textContent)`,
        ),
      );
  }

  clickPin(number: number): void {
    this.framed.run(
      `Array.from(document.querySelector('dash-text-overlay').shadowRoot.querySelectorAll('.pin')).find((pin) => pin.textContent === ${JSON.stringify(String(number))}).click()`,
    );
  }

  close(): void {
    this.framed.close();
  }

  private async awaitReport(props: {
    before: number;
    reports: boolean;
  }): Promise<void> {
    if (!props.reports) {
      await new Promise((resolve) => setTimeout(resolve, settleMs));
      return;
    }
    await vi.waitFor(
      () => {
        if (this.selectionMessages().length <= props.before) {
          throw new Error('The script has not reported the selection yet.');
        }
      },
      { timeout: reportTimeoutMs, interval: 10 },
    );
  }

  static readonly NONCE = nonce;

  static readonly DEFAULT_MARKDOWN = [
    '# Rollout notes',
    '',
    'The benches page moves to the **grouped layout** next week.',
    '',
    '## What changes',
    '',
    '- Benches are grouped by machine.',
    '- The status column moves left.',
    '',
    'Nothing else changes for people on a bench.',
    '',
  ].join('\n');
}
