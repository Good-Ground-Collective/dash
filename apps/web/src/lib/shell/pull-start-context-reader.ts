import type {
  PullAncestor,
  PullStartContext,
} from '#lib/shell/pull-to-refresh-gesture.ts';

const overlaySelector = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[popover]:popover-open',
  '[data-popover-content]',
  'dialog[open]',
].join(',');

/** Reads the live DOM under a touch into the plain description the gesture decides on. */
export class PullStartContextReader {
  static read(props: {
    target: EventTarget | null;
    doc: Document;
  }): PullStartContext {
    const { target, doc } = props;
    const ancestors: PullAncestor[] = [];
    let node = target instanceof Element ? target : null;
    while (node !== null && node !== doc.body && node !== doc.documentElement) {
      ancestors.push(PullStartContextReader.describe(node));
      node = node.parentElement;
    }
    return {
      pageScrollTop: doc.scrollingElement?.scrollTop ?? 0,
      overlayOpen: doc.querySelector(overlaySelector) !== null,
      ancestors,
    };
  }

  private static describe(element: Element): PullAncestor {
    const overflowX = getComputedStyle(element).overflowX;
    const scrollableX = overflowX === 'auto' || overflowX === 'scroll';
    return {
      scrollTop: element.scrollTop,
      scrollsHorizontally:
        scrollableX && element.scrollWidth > element.clientWidth,
      isOverlay: element.matches(overlaySelector),
    };
  }
}
