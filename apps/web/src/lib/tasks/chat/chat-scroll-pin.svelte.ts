/** How far above the newest line still counts as reading it, in pixels. */
const slack = 24;

/** The scroll measures of a transcript. */
export type ScrolledList = Pick<
  HTMLElement,
  'scrollTop' | 'scrollHeight' | 'clientHeight'
>;

/**
 * Keeps a chat's transcript at its newest line while the owner is there. Scrolling up leaves the
 * transcript where the owner put it; scrolling back to the bottom pins it again.
 */
export class ChatScrollPinSvelte {
  private pinned = true;
  private lastTop = 0;

  /** For `{@attach}` on the scrolling list: follows its scrolling, its lines and its size. */
  readonly attach = (list: HTMLElement): (() => void) => {
    const settle = () => this.settle(list);
    const scrolled = () => this.scrolled(list);
    const lines = new MutationObserver(settle);
    const size = new ResizeObserver(settle);

    list.addEventListener('scroll', scrolled, { passive: true });
    list.addEventListener('load', settle, { capture: true });
    lines.observe(list, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    size.observe(list);
    settle();

    return () => {
      list.removeEventListener('scroll', scrolled);
      list.removeEventListener('load', settle, { capture: true });
      lines.disconnect();
      size.disconnect();
    };
  };

  /** Notes where the owner is. Only a move upwards unpins, so lines arriving never do. */
  scrolled(list: ScrolledList): void {
    const below = list.scrollHeight - list.scrollTop - list.clientHeight;
    if (below <= slack) this.pinned = true;
    else if (list.scrollTop < this.lastTop) this.pinned = false;
    this.lastTop = list.scrollTop;
  }

  /** Brings the newest line into view after the transcript changed, when pinned. */
  settle(list: ScrolledList): void {
    if (!this.pinned) return;
    list.scrollTop = list.scrollHeight - list.clientHeight;
    this.lastTop = list.scrollTop;
  }
}
