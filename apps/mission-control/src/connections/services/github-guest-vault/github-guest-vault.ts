import { SealedTokenError } from '#src/connections/errors.ts';
import type {
  GithubGuestRepository,
  RecordedReviewAccess,
  StoredGithubGuest,
} from '#src/connections/repositories/github-guests/github-guest-repository.ts';
import type { TokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';

const fineGrainedPrefix = 'github_pat_';

/** Whether a guest token may post pull request reviews: `unknown` until a review is tried, then what GitHub answered. */
export type ReviewAccess = 'unknown' | RecordedReviewAccess;

/** What the vault may say about a stored guest connection: it opens the token only to read its kind, and exposes no token material. */
export interface HeldGithubGuest {
  connectionId: string;
  organization: string;
  viewerLogin: string;
  lastFour: string;
  fineGrained: boolean;
  reviewAccess: ReviewAccess;
  expiresAt: string | null;
  checkedAt: string;
  connectedAt: string;
}

/** A guest connection's token in the clear, for reading GitHub and posting the reviews its person submits, and for nothing else. */
export interface OpenedGithubGuest {
  organization: string;
  viewerLogin: string;
  token: string;
}

/** Keeps each GitHub guest token sealed at rest, remembers whether it may post reviews, and opens it to read GitHub, to post a review and to tell a fine-grained token kept from before. */
export interface GithubGuestVault {
  /** Seals and stores the token as a new connection of `userId` in `workspaceId`. Null when that organization is already stored. */
  hold(props: {
    userId: string;
    workspaceId: string;
    organization: { externalId: string; login: string; url: string };
    viewerLogin: string;
    token: string;
    expiresAt: Date | null;
  }): Promise<HeldGithubGuest | null>;
  list(props: { workspaceId: string }): Promise<HeldGithubGuest[]>;
  /** The token, or null when there is no such guest connection or its token no longer opens, as after the guest token secret changed: someone adds the organization again. */
  open(props: { connectionId: string }): Promise<OpenedGithubGuest | null>;
  /** What is known of whether the token may post reviews, with the account it acts as. Null when there is no such guest connection. */
  reviewAccess(props: {
    connectionId: string;
  }): Promise<{ viewerLogin: string; reviewAccess: ReviewAccess } | null>;
  /** Remembers what a review attempt showed, as of now. */
  recordReviewAccess(props: {
    connectionId: string;
    access: RecordedReviewAccess;
  }): Promise<void>;
  /** False when the workspace has no such guest connection. */
  discard(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<boolean>;
}

/** Guest tokens sealed with the GitHub guest token secret, bound to their connection so a sealed value can't be moved to another. */
export class SealedGithubGuestVault implements GithubGuestVault {
  private readonly guests: GithubGuestRepository;
  private readonly cipher: TokenCipher;

  constructor(props: { guests: GithubGuestRepository; cipher: TokenCipher }) {
    this.guests = props.guests;
    this.cipher = props.cipher;
  }

  async hold(props: {
    userId: string;
    workspaceId: string;
    organization: { externalId: string; login: string; url: string };
    viewerLogin: string;
    token: string;
    expiresAt: Date | null;
  }): Promise<HeldGithubGuest | null> {
    const connectionId = crypto.randomUUID();
    const stored = await this.guests.save({
      connectionId,
      connectedBy: props.userId,
      workspaceId: props.workspaceId,
      organization: props.organization.login,
      organizationId: props.organization.externalId,
      organizationUrl: props.organization.url,
      viewerLogin: props.viewerLogin,
      sealedToken: this.cipher.seal({
        plaintext: props.token,
        context: SealedGithubGuestVault.context(connectionId),
      }),
      lastFour: props.token.slice(-4),
      expiresAt: props.expiresAt,
    });
    return stored === null ? null : this.held(stored);
  }

  async list(props: { workspaceId: string }): Promise<HeldGithubGuest[]> {
    return (await this.guests.list(props)).map((stored) => this.held(stored));
  }

  async open(props: {
    connectionId: string;
  }): Promise<OpenedGithubGuest | null> {
    const stored = await this.guests.find(props);
    if (stored === null) {
      return null;
    }
    try {
      return {
        organization: stored.organization,
        viewerLogin: stored.viewerLogin,
        token: this.cipher.open({
          sealed: stored.sealedToken,
          context: SealedGithubGuestVault.context(stored.connectionId),
        }),
      };
    } catch (error) {
      if (error instanceof SealedTokenError) {
        return null;
      }
      throw error;
    }
  }

  async reviewAccess(props: {
    connectionId: string;
  }): Promise<{ viewerLogin: string; reviewAccess: ReviewAccess } | null> {
    const stored = await this.guests.find(props);
    return stored === null
      ? null
      : {
          viewerLogin: stored.viewerLogin,
          reviewAccess: SealedGithubGuestVault.reviewAccessOf(stored),
        };
  }

  async recordReviewAccess(props: {
    connectionId: string;
    access: RecordedReviewAccess;
  }): Promise<void> {
    await this.guests.recordReviewAccess({ ...props, at: new Date() });
  }

  async discard(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<boolean> {
    return this.guests.remove(props);
  }

  private held(stored: StoredGithubGuest): HeldGithubGuest {
    return {
      connectionId: stored.connectionId,
      organization: stored.organization,
      viewerLogin: stored.viewerLogin,
      lastFour: stored.lastFour,
      fineGrained: this.isFineGrained(stored),
      reviewAccess: SealedGithubGuestVault.reviewAccessOf(stored),
      expiresAt: stored.expiresAt,
      checkedAt: stored.checkedAt,
      connectedAt: stored.connectedAt,
    };
  }

  /** Read from the token itself, so nothing about its kind is stored beside it. A token that no longer opens reads as classic: it needs adding again for another reason. */
  private isFineGrained(stored: StoredGithubGuest): boolean {
    try {
      return this.cipher
        .open({
          sealed: stored.sealedToken,
          context: SealedGithubGuestVault.context(stored.connectionId),
        })
        .startsWith(fineGrainedPrefix);
    } catch (error) {
      if (error instanceof SealedTokenError) {
        return false;
      }
      throw error;
    }
  }

  private static reviewAccessOf(stored: StoredGithubGuest): ReviewAccess {
    return stored.reviewAccess ?? 'unknown';
  }

  private static context(connectionId: string): string {
    return `${connectionId}:github-guest`;
  }
}
