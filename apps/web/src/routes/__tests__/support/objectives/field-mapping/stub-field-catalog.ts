/** A field as Mission Control lists it. */
interface StubField {
  id: string;
  name: string;
  kind: 'choice' | 'date';
  options: string[];
}

/** A GitHub organization or Jira space the stub maps, with the fields its tracker would list. */
export interface StubScope {
  connectionId: string;
  provider: string;
  scopeNodeId: string;
  title: string;
  account: string;
  fields: StubField[];
}

const githubFields: StubField[] = [
  {
    id: 'Severity',
    name: 'Severity',
    kind: 'choice',
    options: ['Urgent', 'Medium', 'Someday'],
  },
  { id: 'Ship by', name: 'Ship by', kind: 'date', options: [] },
  { id: 'Target date', name: 'Target date', kind: 'date', options: [] },
];

const jiraFields: StubField[] = [
  {
    id: 'priority',
    name: 'Priority',
    kind: 'choice',
    options: ['Highest', 'Medium', 'Lowest'],
  },
  {
    id: 'customfield_10001',
    name: 'Customer impact',
    kind: 'choice',
    options: ['P2 soon', 'Cosmetic'],
  },
  { id: 'duedate', name: 'Due date', kind: 'date', options: [] },
  {
    id: 'customfield_10002',
    name: 'Committed date',
    kind: 'date',
    options: [],
  },
];

const defaults = new Map([
  ['Urgent', 'P1'],
  ['Highest', 'P1'],
  ['Medium', 'P2'],
  ['P2 soon', 'P2'],
  ['Lowest', 'P3'],
]);

/**
 * The scopes of each objectives scenario: the `acme-labs` organization, and in `with-jira` the
 * `FRT` and `NBND` spaces of one Jira site.
 */
export class StubFieldCatalog {
  static scopes(props: {
    scenario: string;
    githubConnectionId: string;
    jiraConnectionId: string;
  }): StubScope[] {
    const { scenario } = props;
    const organization = {
      connectionId: props.githubConnectionId,
      provider: 'github',
      scopeNodeId: 'acme-labs',
      title: 'acme-labs',
      account: 'acme-labs',
      fields: githubFields,
    };
    const spaces = ['FRT', 'NBND'].map((scopeNodeId) => ({
      connectionId: props.jiraConnectionId,
      provider: 'jira',
      scopeNodeId,
      title: 'acme.atlassian.net',
      account: 'Ada Example',
      fields: jiraFields,
    }));

    const github = ['populated', 'sync-error', 'with-jira'].includes(scenario);
    return [
      ...(github ? [organization] : []),
      ...(scenario === 'with-jira' ? spaces : []),
    ];
  }

  static defaultPriority(value: string): string | null {
    return defaults.get(value) ?? null;
  }
}
