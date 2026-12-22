export interface GithubAppPermission {
  /** GitHub's own name for the permission, such as `pull_requests`. */
  permission: string;
  access: 'read' | 'write';
}

/** What flight-rules needs an agent's App to hold in an installation. */
export const githubAppRequiredPermissions: readonly GithubAppPermission[] = [
  { permission: 'contents', access: 'write' },
  { permission: 'pull_requests', access: 'write' },
  { permission: 'issues', access: 'write' },
  { permission: 'actions', access: 'write' },
  { permission: 'workflows', access: 'write' },
  { permission: 'discussions', access: 'write' },
  { permission: 'organization_projects', access: 'write' },
  { permission: 'checks', access: 'read' },
  { permission: 'statuses', access: 'read' },
  { permission: 'metadata', access: 'read' },
  { permission: 'members', access: 'read' },
];
