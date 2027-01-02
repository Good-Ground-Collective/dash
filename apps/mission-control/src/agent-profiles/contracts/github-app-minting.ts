/** One agent's GitHub App and the installation it works through. */
export interface AgentGithubAppCredentials {
  appId: string;
  slug: string;
  privateKey: string;
  installationId: string;
}

export interface GithubAppPermissionNeed {
  /** GitHub's own name for the permission, such as `pull_requests`. */
  permission: string;
  access: 'read' | 'write';
}

/** Why GitHub's answers show an App is unfit to work with. */
export type GithubAppRejection =
  | 'key_mismatch'
  | 'installation_not_found'
  | 'suspended'
  | 'missing_permissions';

export type GithubAppCheck =
  | { ok: true; botLogin: string }
  | {
      ok: false;
      reason: GithubAppRejection;
      /** The permissions the installation lacks, and none for any other reason. */
      missing: readonly GithubAppPermissionNeed[];
    };

/** Mints installation tokens for one App and installation, reusing each until it nears its expiry. A refused request rejects with an error carrying GitHub's HTTP `status`. */
export interface GithubAppMinter {
  mint(): Promise<{ token: string; expiresAt: string }>;
}

/** What an App's installation may do and which repositories it covers. */
export interface GithubAppInstallationGrant {
  suspended: boolean;
  /** The permissions a mission's work needs, each null when the installation has none. */
  permissions: Record<
    'contents' | 'pullRequests' | 'issues' | 'organizationProjects',
    GithubAppPermissionNeed['access'] | null
  >;
  /** Each as `owner/name`. Empty while the installation is suspended, when GitHub lists none. */
  repositories: readonly string[];
}

/** What agent profiles ask of GitHub about an agent's own App. */
export interface GithubAppMinting {
  /** Rejects when GitHub could not be asked. An unfit App is an answer, not a rejection. */
  verify(app: AgentGithubAppCredentials): Promise<GithubAppCheck>;
  minterFor(app: AgentGithubAppCredentials): GithubAppMinter;
  /** Null when the installation is gone. Rejects when GitHub could not be asked. */
  grantOf(
    app: AgentGithubAppCredentials,
  ): Promise<GithubAppInstallationGrant | null>;
}
