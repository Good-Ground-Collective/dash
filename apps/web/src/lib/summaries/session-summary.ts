/** Which words describe a session: the agent's own, or Mission Control's one-line summary of them. */
export class SessionSummary {
  /** The one-line summary when the person has summaries on and one was written for the current message. Otherwise the agent's own message, which is also what shows when there is no message at all (`null`). */
  static shown(props: {
    summary: string | null;
    shortSummary: string | null;
    enabled: boolean;
  }): string | null {
    const { summary, shortSummary, enabled } = props;
    return enabled && shortSummary !== null ? shortSummary : summary;
  }
}
