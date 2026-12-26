/** What a person is told while a tracker's rate limit holds back reads of a connection. */
export class RateLimitPauseMessage {
  static of(props: { provider: string; resetAt: Date }): string {
    return `${RateLimitPauseMessage.providerName(props.provider)}’s rate limit for this connection is used up; Dash reads again after ${props.resetAt.toISOString().slice(11, 16)} UTC.`;
  }

  private static providerName(provider: string): string {
    if (provider === 'github') {
      return 'GitHub';
    }
    return provider === 'jira' ? 'Jira' : provider;
  }
}
