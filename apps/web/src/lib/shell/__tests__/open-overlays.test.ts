import { describe, expect, it } from 'vitest';
import { OpenOverlays } from '#lib/shell/open-overlays.ts';

/** Minimal stand-ins for the DOM, since apps/web has no DOM test library. */
class Fakes {
  /** A document that holds one element for each of the given selector parts. */
  static documentWith(open: string[]): Pick<Document, 'querySelector'> {
    // SAFETY: OpenOverlays only calls querySelector and only checks its result for null.
    return {
      querySelector: (selector: string) =>
        open.some((part) => selector.split(',').includes(part))
          ? ({} as Element)
          : null,
    } as Pick<Document, 'querySelector'>;
  }

  /** An element whose `matches` answers as given. */
  static elementMatching(answer: boolean) {
    return { matches: () => answer };
  }
}

describe('OpenOverlays', () => {
  it('lists every overlay kind in one selector', () => {
    expect(OpenOverlays.SELECTOR.split(',')).toEqual([
      '[role="dialog"]',
      '[role="alertdialog"]',
      '[role="menu"]',
      '[role="listbox"]',
      '[popover]:popover-open',
      '[data-popover-content]',
      'dialog[open]',
    ]);
  });

  it('finds an open dialog or menu', () => {
    expect(OpenOverlays.anyOpen(Fakes.documentWith(['dialog[open]']))).toBe(
      true,
    );
    expect(OpenOverlays.anyOpen(Fakes.documentWith(['[role="menu"]']))).toBe(
      true,
    );
  });

  it('finds nothing when no overlay is open', () => {
    expect(OpenOverlays.anyOpen(Fakes.documentWith([]))).toBe(false);
  });

  it('recognises an element that is an overlay', () => {
    expect(OpenOverlays.isOverlay(Fakes.elementMatching(true))).toBe(true);
    expect(OpenOverlays.isOverlay(Fakes.elementMatching(false))).toBe(false);
  });
});
