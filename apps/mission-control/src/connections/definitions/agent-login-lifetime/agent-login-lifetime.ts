/** How much time an agent's Jira login must still have to be handed out, whichever it is. */
export class AgentLoginLifetime {
  static readonly LEAST_MILLISECONDS = 10 * 60 * 1000;

  static enough(expiresAt: Date): boolean {
    return (
      expiresAt.getTime() - Date.now() >= AgentLoginLifetime.LEAST_MILLISECONDS
    );
  }
}
