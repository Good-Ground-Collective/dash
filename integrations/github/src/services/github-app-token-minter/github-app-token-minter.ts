import { createAppAuth } from '@octokit/auth-app';
import { z } from 'zod';

import { githubAppConfigSchema } from '#src/contracts/github-app-config.ts';
import {
  githubAppInstallationResponseSchema,
  githubAppResponseSchema,
} from '#src/contracts/github-app-identity/github-app-identity.ts';
import { githubErrorStatusSchema } from '#src/contracts/github-error-status/github-error-status.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import {
  type GithubAppPermission,
  githubAppRequiredPermissions,
} from '#src/definitions/github-app-permissions/github-app-required-permissions.ts';
import type { GithubAppVerdict } from '#src/definitions/github-app-verdict/github-app-verdict.ts';

const githubAppTokenMinterPropsSchema = githubAppConfigSchema
  .pick({ appId: true, slug: true, privateKey: true })
  .extend({
    request: z.custom<GithubRequest>((value) => value instanceof Function),
  });

export type GithubAppTokenMinterProps = z.input<
  typeof githubAppTokenMinterPropsSchema
>;

/** Vouches for one GitHub App's installations and issues the tokens that act on them. */
export interface GithubAppTokenIssuer {
  /** A verdict that the App is unfit is an answer, not a rejection. */
  verify(props: { installationId: string }): Promise<GithubAppVerdict>;
  mint(props: {
    installationId: string;
  }): Promise<{ token: string; expiresAt: string }>;
}

/**
 * Checks one agent's GitHub App and mints installation tokens for it, so the private key never
 * leaves this process. `@octokit/auth-app` caches each installation token for the life of the
 * instance. A refused request rejects with `@octokit/request`'s error, which redacts the
 * `authorization` header.
 */
export class GithubAppTokenMinter implements GithubAppTokenIssuer {
  private readonly appId: string;
  private readonly slug: string;
  private readonly request: GithubRequest;
  private readonly auth: ReturnType<typeof createAppAuth>;

  constructor(props: GithubAppTokenMinterProps) {
    const { appId, slug, privateKey, request } =
      githubAppTokenMinterPropsSchema.parse(props);
    this.appId = appId;
    this.slug = slug;
    this.request = request;
    this.auth = createAppAuth({ appId, privateKey, request });
  }

  async verify(props: { installationId: string }): Promise<GithubAppVerdict> {
    const { token } = await this.auth({ type: 'app' });
    const headers = { authorization: `Bearer ${token}` };

    if (!(await this.isKeyOfThisApp(headers))) {
      return { ok: false, reason: 'key_mismatch' };
    }

    const installation = await this.findInstallation({
      headers,
      installationId: props.installationId,
    });
    if (installation === null || installation.appId !== this.appId) {
      return { ok: false, reason: 'installation_not_found' };
    }
    if (installation.suspended) {
      return { ok: false, reason: 'suspended' };
    }

    const missing = this.missingFrom(installation.permissions);
    if (missing.length > 0) {
      return { ok: false, reason: 'missing_permissions', missing };
    }
    return { ok: true, appSlug: this.slug, botLogin: `${this.slug}[bot]` };
  }

  async mint(props: {
    installationId: string;
  }): Promise<{ token: string; expiresAt: string }> {
    const { token, expiresAt } = await this.auth({
      type: 'installation',
      installationId: props.installationId,
    });
    return { token, expiresAt };
  }

  /** GitHub answers 401 to a JWT the App's keys did not sign. */
  private async isKeyOfThisApp(headers: {
    authorization: string;
  }): Promise<boolean> {
    try {
      const { data } = await this.request('GET /app', { headers });
      const app = githubAppResponseSchema.parse(data);
      return app.appId === this.appId && app.slug === this.slug;
    } catch (error) {
      if (githubErrorStatusSchema.safeParse(error).data?.status === 401) {
        return false;
      }
      throw error;
    }
  }

  private async findInstallation(props: {
    headers: { authorization: string };
    installationId: string;
  }) {
    try {
      const { data } = await this.request(
        'GET /app/installations/{installation_id}',
        {
          headers: props.headers,
          installation_id: Number(props.installationId),
        },
      );
      return githubAppInstallationResponseSchema.parse(data);
    } catch (error) {
      if (githubErrorStatusSchema.safeParse(error).data?.status === 404) {
        return null;
      }
      throw error;
    }
  }

  /** GitHub's `write` and `admin` levels both include reading, and `admin` includes writing. */
  private missingFrom(granted: Record<string, string>): GithubAppPermission[] {
    return githubAppRequiredPermissions.filter(({ permission, access }) => {
      const level = granted[permission];
      const sufficient =
        access === 'read' ? ['read', 'write', 'admin'] : ['write', 'admin'];
      return level === undefined || !sufficient.includes(level);
    });
  }
}
