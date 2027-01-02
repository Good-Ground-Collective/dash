import type {
  JiraAppConnection,
  JiraAppConnectionRepository,
} from '#src/jira-agent-access/repositories/jira-app-connections/jira-app-connection-repository.ts';

/** App connections in memory, one for each workspace and site, as the database keeps them. */
export class InMemoryJiraAppConnectionRepository implements JiraAppConnectionRepository {
  readonly rows = new Map<string, JiraAppConnection>();

  async find(props: {
    workspaceId: string;
    site: string;
  }): Promise<JiraAppConnection | null> {
    return this.rows.get(InMemoryJiraAppConnectionRepository.at(props)) ?? null;
  }

  async list(props: { workspaceId: string }): Promise<JiraAppConnection[]> {
    return [...this.rows.values()]
      .filter((row) => row.workspaceId === props.workspaceId)
      .sort((left, right) => left.site.localeCompare(right.site));
  }

  async save(connection: JiraAppConnection): Promise<void> {
    this.rows.set(
      InMemoryJiraAppConnectionRepository.at(connection),
      connection,
    );
  }

  async remove(props: { workspaceId: string; site: string }): Promise<boolean> {
    return this.rows.delete(InMemoryJiraAppConnectionRepository.at(props));
  }

  private static at(props: { workspaceId: string; site: string }): string {
    return `${props.workspaceId} ${props.site}`;
  }
}
