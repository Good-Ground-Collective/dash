import { SealedTokenError } from '#src/connections/errors.ts';
import type { ProjectsTokenRepository } from '#src/connections/repositories/projects-tokens/projects-token-repository.ts';
import type { TokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';

/** What the vault may say about a token without opening it. */
export interface HeldProjectsToken {
  lastFour: string;
  scopes: readonly string[];
}

/** Keeps each connection's personal Projects token sealed at rest, and opens it only to read Projects. */
export interface ProjectsTokenVault {
  /** Seals and stores `token`, replacing the connection's earlier one. */
  hold(props: {
    workspaceId: string;
    connectionId: string;
    token: string;
    scopes: readonly string[];
  }): Promise<void>;
  /** The last four characters and scopes, or null when the connection holds no token. */
  describe(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<HeldProjectsToken | null>;
  /** The token, or null when there is none or it no longer opens, as after the Projects token secret changed: the person adds one again. */
  open(props: { connectionId: string }): Promise<string | null>;
  /** False when the connection held no token. */
  discard(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<boolean>;
}

/** Projects tokens sealed with the Projects token secret, bound to their connection so a sealed value can't be moved to another. */
export class SealedProjectsTokenVault implements ProjectsTokenVault {
  private readonly tokens: ProjectsTokenRepository;
  private readonly cipher: TokenCipher;

  constructor(props: { tokens: ProjectsTokenRepository; cipher: TokenCipher }) {
    this.tokens = props.tokens;
    this.cipher = props.cipher;
  }

  async hold(props: {
    workspaceId: string;
    connectionId: string;
    token: string;
    scopes: readonly string[];
  }): Promise<void> {
    await this.tokens.save({
      workspaceId: props.workspaceId,
      connectionId: props.connectionId,
      sealedToken: this.cipher.seal({
        plaintext: props.token,
        context: SealedProjectsTokenVault.context(props.connectionId),
      }),
      lastFour: props.token.slice(-4),
      scopes: props.scopes,
    });
  }

  async describe(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<HeldProjectsToken | null> {
    const stored = await this.tokens.find(props);
    return stored === null
      ? null
      : { lastFour: stored.lastFour, scopes: stored.scopes };
  }

  async open(props: { connectionId: string }): Promise<string | null> {
    const stored = await this.tokens.findByConnection(props);
    if (stored === null) {
      return null;
    }
    try {
      return this.cipher.open({
        sealed: stored.sealedToken,
        context: SealedProjectsTokenVault.context(props.connectionId),
      });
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
    return this.tokens.remove(props);
  }

  private static context(connectionId: string): string {
    return `${connectionId}:projects`;
  }
}
