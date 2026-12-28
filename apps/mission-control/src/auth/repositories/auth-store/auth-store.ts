import type { BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';

import {
  accountTable,
  deviceCodeTable,
  passkeyTable,
  recoveryCodeTable,
  sessionTable,
  setupTokenTable,
  userTable,
  verificationTable,
} from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { HashedDeviceCodes } from '#src/auth/repositories/auth-store/hashed-device-codes.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { workspaceInviteTable } from '#src/workspaces/repositories/workspace-invites/workspace-invites-table.ts';
import {
  workspaceMemberTable,
  workspaceTable,
} from '#src/workspaces/repositories/workspaces/workspaces-table.ts';
import { apikeyTable } from '#src/auth/repositories/auth-store/apikey-table.ts';

/** The storage Better Auth reads and writes through: Drizzle in Postgres, or Better Auth's memory adapter in tests. */
export type AuthStorage = NonNullable<BetterAuthOptions['database']>;

/** Where Better Auth keeps its models: users, sessions, accounts, verification values, passkeys, the setup token, API keys, recovery codes, bench pairing requests, the first workspace with its owner, and the invites a new person signs up through. */
export interface AuthStore {
  readonly storage: AuthStorage;
}

/** Better Auth's models in Mission Control's Postgres through Drizzle. Device codes are stored as hashes (see `HashedDeviceCodes`). Transactions are on, which the adapter leaves off by default, so multi-step writes such as setup enrolment commit or roll back together. */
export class DrizzleAuthStore implements AuthStore {
  readonly storage: AuthStorage;

  constructor(props: { database: Database }) {
    const drizzle = drizzleAdapter(props.database.system, {
      provider: 'pg',
      transaction: true,
      schema: {
        user: userTable,
        session: sessionTable,
        account: accountTable,
        verification: verificationTable,
        passkey: passkeyTable,
        setupToken: setupTokenTable,
        apikey: apikeyTable,
        recoveryCode: recoveryCodeTable,
        deviceCode: deviceCodeTable,
        workspace: workspaceTable,
        workspaceMember: workspaceMemberTable,
        workspaceInvite: workspaceInviteTable,
      },
    });
    const deviceCodes = new HashedDeviceCodes();
    this.storage = (options: BetterAuthOptions) =>
      deviceCodes.wrap(drizzle(options));
  }
}
