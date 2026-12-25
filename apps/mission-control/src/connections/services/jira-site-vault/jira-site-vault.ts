import { SealedTokenError } from '#src/connections/errors.ts';
import type {
  JiraSiteRepository,
  StoredJiraSite,
} from '#src/connections/repositories/jira-sites/jira-site-repository.ts';
import type { TokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';

/** What the vault may say about a stored site without opening its token. */
export interface HeldJiraSite {
  connectionId: string;
  connectedBy: string;
  site: string;
  accountName: string;
  lastFour: string;
  checkedAt: string;
  connectedAt: string;
}

/** A site with its credentials in the clear, for reading Jira and for nothing else. */
export interface OpenedJiraSite {
  site: string;
  email: string;
  token: string;
}

/** Keeps each Jira site's API token sealed at rest, and opens it only to read Jira. */
export interface JiraSiteVault {
  /** Seals and stores the token as a new connection of `userId` in `workspaceId`. Null when that site is already stored with that email. */
  hold(props: {
    userId: string;
    workspaceId: string;
    site: string;
    email: string;
    token: string;
    accountId: string;
    accountName: string;
  }): Promise<HeldJiraSite | null>;
  list(props: { workspaceId: string }): Promise<HeldJiraSite[]>;
  /** The credentials, or null when there is no such site or its token no longer opens, as after the Jira token secret changed: someone adds the site again. */
  open(props: { connectionId: string }): Promise<OpenedJiraSite | null>;
  /** False when the workspace has no such site. */
  discard(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<boolean>;
}

/** Jira tokens sealed with the Jira token secret, bound to their connection so a sealed value can't be moved to another. */
export class SealedJiraSiteVault implements JiraSiteVault {
  private readonly sites: JiraSiteRepository;
  private readonly cipher: TokenCipher;

  constructor(props: { sites: JiraSiteRepository; cipher: TokenCipher }) {
    this.sites = props.sites;
    this.cipher = props.cipher;
  }

  async hold(props: {
    userId: string;
    workspaceId: string;
    site: string;
    email: string;
    token: string;
    accountId: string;
    accountName: string;
  }): Promise<HeldJiraSite | null> {
    const connectionId = crypto.randomUUID();
    const stored = await this.sites.save({
      connectionId,
      connectedBy: props.userId,
      workspaceId: props.workspaceId,
      site: props.site,
      email: props.email,
      accountId: props.accountId,
      accountName: props.accountName,
      sealedToken: this.cipher.seal({
        plaintext: props.token,
        context: SealedJiraSiteVault.context(connectionId),
      }),
      lastFour: props.token.slice(-4),
    });
    return stored === null ? null : SealedJiraSiteVault.held(stored);
  }

  async list(props: { workspaceId: string }): Promise<HeldJiraSite[]> {
    return (await this.sites.list(props)).map((stored) =>
      SealedJiraSiteVault.held(stored),
    );
  }

  async open(props: { connectionId: string }): Promise<OpenedJiraSite | null> {
    const stored = await this.sites.find(props);
    if (stored === null) {
      return null;
    }
    try {
      return {
        site: stored.site,
        email: stored.email,
        token: this.cipher.open({
          sealed: stored.sealedToken,
          context: SealedJiraSiteVault.context(stored.connectionId),
        }),
      };
    } catch (error) {
      if (error instanceof SealedTokenError) {
        return null;
      }
      throw error;
    }
  }

  async discard(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<boolean> {
    return this.sites.remove(props);
  }

  private static held(stored: StoredJiraSite): HeldJiraSite {
    return {
      connectionId: stored.connectionId,
      connectedBy: stored.connectedBy,
      site: stored.site,
      accountName: stored.accountName,
      lastFour: stored.lastFour,
      checkedAt: stored.checkedAt,
      connectedAt: stored.connectedAt,
    };
  }

  private static context(connectionId: string): string {
    return `${connectionId}:jira`;
  }
}
