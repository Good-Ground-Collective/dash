/**
 * Where a priority and due date mapping applies: a GitHub organization (or personal account) by
 * its login, covering every Project it owns, or one Jira space by its issue-key prefix. Nothing
 * applies across scopes.
 */
export class FieldMappingScopes {
  static isJiraSpace(provider: string): boolean {
    return provider === 'jira';
  }

  /** Whether two spellings name one scope, since neither logins nor space keys differ by case. */
  static isSame(left: string, right: string): boolean {
    return (
      FieldMappingScopes.canonical(left) === FieldMappingScopes.canonical(right)
    );
  }

  /** The one spelling priority values are stored under, so case never splits a value in two. */
  static canonical(scopeNodeId: string): string {
    return scopeNodeId.toLowerCase();
  }
}
