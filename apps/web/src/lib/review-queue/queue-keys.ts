/** What a key press does in the review queue. */
export type QueueAction =
  'next' | 'previous' | 'open' | 'openGithub' | 'snooze';

/** A key press as the queue decides on it, with the page state read into plain facts. */
export interface QueueKeyPress {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  defaultPrevented: boolean;
  /** Focus is in a field that takes typing. */
  targetIsEditable: boolean;
  /** A dialog, popover or menu is open. */
  overlayOpen: boolean;
  /** Focus is on a link or button, which activates itself on Enter. */
  targetIsControl: boolean;
}

const editableSelector =
  'input, textarea, select, pre, [contenteditable]:not([contenteditable="false"])';

const overlaySelector = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[popover]:popover-open',
  '[data-popover-content]',
  'dialog[open]',
].join(',');

const letterActions = new Map<string, QueueAction>([
  ['j', 'next'],
  ['k', 'previous'],
  ['o', 'openGithub'],
  ['s', 'snooze'],
]);

/** Decides which queue action, if any, a key press asks for. */
export class QueueKeys {
  /** The action for a key press, or `null` when the queue leaves the key alone. */
  static actionOf(press: QueueKeyPress): QueueAction | null {
    if (press.altKey || press.ctrlKey || press.metaKey || press.shiftKey) {
      return null;
    }
    if (press.defaultPrevented || press.targetIsEditable || press.overlayOpen) {
      return null;
    }
    if (press.key === 'Enter') return press.targetIsControl ? null : 'open';
    return letterActions.get(press.key.toLowerCase()) ?? null;
  }

  /** The action for a live keyboard event, reading its target and the page's open overlays. */
  static actionOfEvent(
    event: KeyboardEvent,
    doc: Document,
  ): QueueAction | null {
    const target = event.target instanceof Element ? event.target : null;
    return QueueKeys.actionOf({
      key: event.key,
      altKey: event.altKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey,
      defaultPrevented: event.defaultPrevented,
      targetIsEditable: target?.closest(editableSelector) != null,
      overlayOpen: doc.querySelector(overlaySelector) !== null,
      targetIsControl: target?.closest('a, button') != null,
    });
  }
}
