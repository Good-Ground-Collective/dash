export class JiraAppAccountLookupNotRegisteredError extends Error {
  override name = 'JiraAppAccountLookupNotRegisteredError';

  constructor() {
    super('Register the Jira app account lookup before using it');
  }
}
