/** The dialogs, popovers and menus that sit above the page and own the keyboard and touches while open. */
export class OpenOverlays {
  static readonly SELECTOR = [
    '[role="dialog"]',
    '[role="alertdialog"]',
    '[role="menu"]',
    '[role="listbox"]',
    '[popover]:popover-open',
    '[data-popover-content]',
    'dialog[open]',
  ].join(',');

  /** Whether any overlay is open in the document. */
  static anyOpen(doc: Pick<Document, 'querySelector'>): boolean {
    return doc.querySelector(OpenOverlays.SELECTOR) !== null;
  }

  /** Whether the element is itself an overlay. */
  static isOverlay(element: {
    matches: (selector: string) => boolean;
  }): boolean {
    return element.matches(OpenOverlays.SELECTOR);
  }
}
