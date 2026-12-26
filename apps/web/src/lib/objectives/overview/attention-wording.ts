/** The words of the Overview's Needs attention list. */
export class AttentionWording {
  /** “Blocked by #12”, or “Blocked by #12 and 2 more”. */
  static blocked(props: { ref: string; moreCount: number }): string {
    const { ref, moreCount } = props;
    const more = moreCount === 0 ? '' : ` and ${String(moreCount)} more`;
    return `Blocked by ${ref}${more}`;
  }

  static overdue(days: number): string {
    return `${String(days)} ${days === 1 ? 'day' : 'days'} overdue`;
  }

  static idle(workingDays: number): string {
    const days = workingDays === 1 ? 'day' : 'days';
    return `Idle ${String(workingDays)} working ${days}`;
  }

  static openName(ref: string): string {
    return `Open ${ref} in the tracker`;
  }
}
