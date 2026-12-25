/**
 * Where a priority and due date mapping applies: a GitHub organization (or personal account) by
 * its login, covering every Project it owns, or one Jira space by its issue-key prefix. Nothing
 * applies across scopes.
 */
export class FieldMappingScopes {
  /** Whether the provider's scopes are Jira spaces rather than GitHub logins. */
  static isJiraSpace(provider: string): boolean {
    return provider === 'jira';
  }

  /** Whether two spellings name one scope, since neither logins nor space keys differ by case. */
  static isSame(left: string, right: string): boolean {
    return left.toLowerCase() === right.toLowerCase();
  }
}
