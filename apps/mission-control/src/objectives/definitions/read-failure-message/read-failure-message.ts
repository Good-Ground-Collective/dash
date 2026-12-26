/** What a person is told about a failed read that left nothing more specific to show. */
export class ReadFailureMessage {
  static of(props: { provider: string }): string {
    const read = props.provider === 'jira' ? 'Jira' : 'the tracker';
    return `Reading ${read} failed. Dash tries again at the next sync.`;
  }
}
