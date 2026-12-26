/** What a waiting message's controls say. */
export class ChatWaitingWording {
  static readonly BUBBLE = 'Not yet read';
  static readonly SEND_NOW = 'Send now';
  static readonly EDIT = 'Edit';
  static readonly EDITOR = 'Edit message';
  static readonly SAVE = 'Save';
  static readonly CANCEL = 'Cancel';

  /** The keys that send now, as the keyboard of `platform` labels them. */
  static sendNowKeys(platform: string): string {
    return /Mac|iPhone|iPad/u.test(platform) ? '⌘↵' : '⌃↵';
  }
}
