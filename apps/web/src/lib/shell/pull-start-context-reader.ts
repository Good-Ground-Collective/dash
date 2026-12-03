import { OpenOverlays } from '#lib/shell/open-overlays.ts';
import type {
  PullAncestor,
  PullStartContext,
} from '#lib/shell/pull-to-refresh-gesture.ts';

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
      overlayOpen: OpenOverlays.anyOpen(doc),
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
      isOverlay: OpenOverlays.isOverlay(element),
      claimsTouch: element.hasAttribute('data-claims-touch'),
    };
  }
}
