export class JiraAgentAccessOffError extends Error {
  override name = 'JiraAgentAccessOffError';

  constructor() {
    super('The module has no access without the Jira token secret');
  }
}
