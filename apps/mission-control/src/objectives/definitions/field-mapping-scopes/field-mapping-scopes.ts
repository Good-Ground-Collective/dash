import type { MappedField } from '#src/objectives/contracts/field-mapping.ts';

/**
 * Where a priority and due date mapping applies: a GitHub organization (or personal account) by
 * its login, covering every Project it owns, or one Jira space by its issue-key prefix. Nothing
 * applies across scopes.
 */
export class FieldMappingScopes {
  /** The id of Jira's system Priority, which a space with no chosen priority field reads. */
  static readonly JIRA_PRIORITY_FIELD_ID = 'priority';

  /** Jira's own Due date, which a space with no chosen due date field reads. */
  static readonly JIRA_DUE_DATE_FIELD = { id: 'duedate', name: 'Due date' };

  /**
   * What a Jira space that turned due dates off holds, since choosing nothing there means Jira's
   * own. A GitHub organization turns them off by holding no field.
   */
  static readonly NO_DUE_DATE = { id: 'none', name: 'None' };

  /**
   * Matches a GitHub Project's address, capturing its owner's login. Both JavaScript and Postgres
   * run it, so it has no named group.
   */
  static readonly PROJECT_OWNER_PATTERN = '/(?:orgs|users)/([^/]+)/projects/';

  /** The space key in a Jira issue's address, or undefined for any other address. */
  static spaceKeyOf(url: string): string | undefined {
    return /\/browse\/(?<key>[A-Za-z0-9_]+)-\d+/u.exec(url)?.groups?.['key'];
  }

  /** The login in a GitHub Project's address, or undefined for any other address. */
  static ownerLoginOf(url: string): string | undefined {
    return new RegExp(FieldMappingScopes.PROJECT_OWNER_PATTERN, 'u').exec(
      url,
    )?.[1];
  }

  static isJiraSpace(provider: string): boolean {
    return provider === 'jira';
  }

  /**
   * The id of the field a scope's priority values come from: the chosen one, else Jira's system
   * Priority. Null for a GitHub scope with none chosen, which reads labels.
   */
  static priorityFieldRead(props: {
    provider: string;
    chosen: string | null;
  }): string | null {
    const fallback = FieldMappingScopes.isJiraSpace(props.provider)
      ? FieldMappingScopes.JIRA_PRIORITY_FIELD_ID
      : null;
    return props.chosen ?? fallback;
  }

  /**
   * The field a scope's due dates come from: the chosen one, else Jira's own Due date. Null for a
   * Jira space that turned them off and for a GitHub scope with none chosen. A GitHub field's id is
   * its name, so one named `none` there is a field like any other.
   */
  static dueDateFieldRead(props: {
    provider: string;
    chosen: MappedField | null;
  }): MappedField | null {
    if (!FieldMappingScopes.isJiraSpace(props.provider)) return props.chosen;
    if (props.chosen?.id === FieldMappingScopes.NO_DUE_DATE.id) return null;
    return props.chosen ?? FieldMappingScopes.JIRA_DUE_DATE_FIELD;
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
