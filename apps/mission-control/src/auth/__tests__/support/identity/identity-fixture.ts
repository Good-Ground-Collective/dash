import { memoryAdapter } from 'better-auth/adapters/memory';
import { makeSignature } from 'better-auth/crypto';

import type { DeviceRegistry } from '#src/auth/services/device-registry/device-registry.ts';
import {
  BetterAuthIdentity,
  type IdentitySettings,
} from '#src/auth/services/identity/identity.ts';

const secret = 'test-secret-that-is-at-least-32-characters';

export const localSettings: IdentitySettings = {
  secret,
  baseUrl: 'http://localhost:3000',
  webOrigin: 'http://localhost:5173',
  trustedOrigins: ['http://localhost:5173'],
  secureCookies: false,
};

export const productionSettings: IdentitySettings = {
  secret,
  baseUrl: 'https://dash.doublel.studio/mc',
  webOrigin: 'https://dash.doublel.studio',
  trustedOrigins: ['https://dash.doublel.studio'],
  secureCookies: true,
};

/** Better Auth for Dash over an in-memory store, which signs a person in without a passkey ceremony. */
export class IdentityFixture {
  readonly identity: BetterAuthIdentity;

  constructor(props: {
    settings: IdentitySettings;
    deviceRegistry?: Pick<DeviceRegistry, 'verify' | 'switchWorkspace'>;
  }) {
    this.identity = new BetterAuthIdentity({
      ...props.settings,
      deviceRegistry: props.deviceRegistry,
      storage: memoryAdapter({
        user: [],
        session: [],
        account: [],
        verification: [],
        passkey: [],
        setupToken: [],
        recoveryCode: [],
        workspace: [],
        workspaceMember: [],
      }),
    });
  }

  async signIn(
    props: { image?: string; email?: string } = {},
  ): Promise<{ cookie: string; expiresAt: Date }> {
    const context = await this.identity.auth.$context;
    const person = await context.internalAdapter.createUser(
      {
        name: 'Ada',
        email: props.email ?? 'ada@example.com',
        image: props.image ?? null,
      },
      { method: 'test' },
    );
    const session = await context.internalAdapter.createSession(person.id);
    const signature = await makeSignature(session.token, secret);
    return {
      cookie: `${context.authCookies.sessionToken.name}=${session.token}.${signature}`,
      expiresAt: session.expiresAt,
    };
  }
}
