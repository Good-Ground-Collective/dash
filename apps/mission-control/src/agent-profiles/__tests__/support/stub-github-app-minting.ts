import { generateKeyPairSync } from 'node:crypto';

import type {
  AgentGithubAppCredentials,
  GithubAppCheck,
  GithubAppInstallationGrant,
  GithubAppMinter,
  GithubAppMinting,
} from '#src/agent-profiles/contracts/github-app-minting.ts';

/** GitHub as agents' Apps see it. It vouches for every App and mints numbered tokens, one per minter, unless told otherwise. */
export class StubGithubAppMinting implements GithubAppMinting {
  readonly verified: AgentGithubAppCredentials[] = [];
  readonly built: AgentGithubAppCredentials[] = [];
  /** What the next checks answer. Null vouches for the App. */
  check: GithubAppCheck | null = null;
  /** Rejects every check and mint with this while set. */
  failure: Error | null = null;
  /** What every installation grants. Null says it is gone. */
  grant: GithubAppInstallationGrant | null = {
    suspended: false,
    permissions: {
      contents: 'write',
      pullRequests: 'write',
      issues: 'write',
      organizationProjects: 'write',
    },
    repositories: ['example/widgets'],
  };
  /** When the tokens minted from now on expire. */
  expiresAt = '2030-01-01T01:00:00Z';
  private minted = 0;

  async verify(app: AgentGithubAppCredentials): Promise<GithubAppCheck> {
    this.verified.push(app);
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.check ?? { ok: true, botLogin: `${app.slug}[bot]` };
  }

  minterFor(app: AgentGithubAppCredentials): GithubAppMinter {
    this.built.push(app);
    let kept: { token: string; expiresAt: string } | undefined;
    return {
      mint: async () => {
        if (this.failure !== null) {
          throw this.failure;
        }
        kept ??= {
          token: `ghs_${(this.minted += 1)}`,
          expiresAt: this.expiresAt,
        };
        return kept;
      },
    };
  }

  async grantOf(): Promise<GithubAppInstallationGrant | null> {
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.grant;
  }

  /** A throwaway PKCS#1 RSA key. */
  static privateKey(): string {
    return generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    }).privateKey;
  }

  /** An error carrying GitHub's HTTP status, as `@octokit/request` rejects. */
  static answering(
    status: number,
    message = `GitHub answered ${status}`,
  ): Error {
    return Object.assign(new Error(message), { status });
  }

  /** GitHub's refusal to mint for a suspended installation. */
  static suspended(): Error {
    return StubGithubAppMinting.answering(
      403,
      'This installation has been suspended',
    );
  }

  /** GitHub's 403 to a caller over a rate limit. */
  static rateLimited(): Error {
    return StubGithubAppMinting.answering(
      403,
      'You have exceeded a secondary rate limit',
    );
  }
}
