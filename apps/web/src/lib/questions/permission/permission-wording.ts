/** The words a permission card and its answer bar show. */
export class PermissionWording {
  static readonly ALLOW = 'Allow once';
  static readonly DENY = 'Deny';
  static readonly SEND_DENIAL = 'Send denial';
  static readonly BACK = 'Back';
  static readonly NOTE_LABEL = 'Why? Optional, the agent sees it';
  static readonly NOTE_LIMIT = 4000;
  static readonly SCOPE =
    'Allows this one run only. Nothing about your permission settings changes.';

  /** What the choice so far amounts to, for a draft's summary. */
  static summary(choice: 'allow' | 'deny' | null): string {
    if (choice === null) return 'Choose Allow once or Deny.';
    return choice === 'allow'
      ? PermissionWording.ALLOW
      : PermissionWording.DENY;
  }

  /** The card's accessible name. */
  static label(agent: string): string {
    return `Permission request from ${agent}`;
  }

  /** The heading above the command. */
  static heading(props: { agent: string; tool: string }): string {
    return `${props.agent} wants to run ${props.tool}`;
  }
}
