/** The parts of a key press that decide what Enter does in a box that writes to the agent. */
export interface ChatKeyPress {
  key: string;
  isComposing: boolean;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

export class ChatEnterKey {
  /**
   * `send` for Enter, `now` for Ctrl+Enter or Cmd+Enter, and `null` for any press the box keeps
   * for itself: Shift+Enter's new line, a word still being composed, and every other key.
   */
  static of(press: ChatKeyPress): 'send' | 'now' | null {
    if (press.key !== 'Enter' || press.isComposing) return null;
    if (press.shiftKey || press.altKey) return null;
    return press.ctrlKey || press.metaKey ? 'now' : 'send';
  }
}
