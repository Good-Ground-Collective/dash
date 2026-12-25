import { sql } from 'drizzle-orm';
import pg from 'pg';
import { vi } from 'vitest';

import { PasskeyBrowser } from '#src/auth/__tests__/support/passkey-browser.ts';
import { passkeyWebOrigin } from '#src/auth/__tests__/support/passkey-identity.ts';
import { DrizzleAuthStore } from '#src/auth/repositories/auth-store/auth-store.ts';
import {
  passkeyTable,
  sessionTable,
  setupTokenTable,
  userTable,
  verificationTable,
} from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { BetterAuthIdentity } from '#src/auth/services/identity/identity.ts';
import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import {
  createdInviteSchema,
  inviteEnrolmentSchema,
} from '#src/workspaces/contracts/workspace-invite.ts';
import type { WorkspaceRole } from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';
import { WorkspacesModule } from '#src/workspaces/module.ts';
import { workspaceInviteTable } from '#src/workspaces/repositories/workspace-invites/workspace-invites-table.ts';
import { DrizzleWorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  workspaceMemberTable,
  workspaceTable,
} from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/** A response reduced to what invite tests assert on. */
export interface Answer {
  statusCode: number;
  body: unknown;
}

/** A newcomer part way through signing up: their browser, holding the ceremony options. */
export interface Ceremony {
  finish(): Promise<Answer>;
}

/**
 * Dash's own identity and workspaces module over a migrated Postgres database, so invites are
 * redeemed in real transactions. After each reset Ada has run setup and owns one workspace.
 */
export class InviteDeployment {
  readonly database: PostgresDatabase;
  readonly workspaces: DrizzleWorkspaceRepository;
  private readonly serverUrl: string;
  private identity: BetterAuthIdentity | undefined;
  private app: ZodFastifyInstance | undefined;
  private owner: PasskeyBrowser | undefined;

  private constructor(props: {
    database: PostgresDatabase;
    serverUrl: string;
  }) {
    this.database = props.database;
    this.serverUrl = props.serverUrl;
    this.workspaces = new DrizzleWorkspaceRepository(props);
  }

  get ada(): PasskeyBrowser {
    return this.owner!;
  }

  async reset(): Promise<void> {
    await this.app?.close();
    await this.database.orm.delete(workspaceTable);
    await this.database.orm.delete(userTable);
    await this.database.orm.delete(setupTokenTable);
    await this.database.orm.delete(verificationTable);

    this.identity = new BetterAuthIdentity({
      storage: new DrizzleAuthStore({ database: this.database }).storage,
      secret: 'test-secret-that-is-at-least-32-characters',
      baseUrl: 'http://localhost:3000',
      webOrigin: passkeyWebOrigin,
      trustedOrigins: [passkeyWebOrigin],
      secureCookies: false,
      rateLimitMax: 10_000,
    });
    this.app = await new HttpServer({
      config: {
        corsOrigins: [passkeyWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        WorkspacesModule.on({
          database: this.database,
          auth: { identity: this.identity },
        }),
      ],
      carriesNativeCredential: () => false,
    }).build();

    this.owner = this.browser();
    await this.owner.setUp({
      token: (await this.identity.issueSetupToken()) ?? '',
      workspaceName: 'Analytical Engines',
    });
  }

  async close(): Promise<void> {
    await this.app?.close();
    await this.database.close();
  }

  browser(): PasskeyBrowser {
    return new PasskeyBrowser({
      identity: this.identity!,
      origin: passkeyWebOrigin,
    });
  }

  async workspaceId(): Promise<string> {
    const [workspace] = await this.database.orm
      .select({ id: workspaceTable.id })
      .from(workspaceTable)
      .orderBy(workspaceTable.createdAt);
    return workspace!.id;
  }

  async personId(email: string): Promise<string> {
    const people = await this.database.orm.select().from(userTable);
    return people.find((person) => person.email === email)!.id;
  }

  /** A link from Ada into her active workspace. */
  async invite(
    role: WorkspaceRole = 'member',
  ): Promise<{ id: string; token: string }> {
    const made = await this.send({
      browser: this.ada,
      path: '',
      body: { role },
    });
    return createdInviteSchema.parse(made.body);
  }

  /** Posts to the invite routes as whoever `browser` is signed in as. */
  async send(props: {
    path: string;
    body: object;
    browser?: PasskeyBrowser;
  }): Promise<Answer> {
    const response = await this.app!.inject({
      method: 'POST',
      url: `/api/workspaces/invites${props.path}`,
      headers: {
        origin: passkeyWebOrigin,
        cookie: props.browser?.cookieHeader() ?? '',
      },
      payload: props.body,
    });
    return { statusCode: response.statusCode, body: response.json() };
  }

  async begin(props: {
    browser: PasskeyBrowser;
    token: string;
    email?: string;
  }): Promise<Response> {
    return props.browser.post(
      '/invites/begin',
      JSON.stringify({
        token: props.token,
        name: 'Grace Hopper',
        email: props.email ?? 'grace@example.com',
      }),
    );
  }

  /** Begins sign-up and fetches the passkey options, stopping short of verification. */
  async startSignUp(props: {
    token: string;
    email?: string;
  }): Promise<Ceremony> {
    const browser = this.browser();
    const begun = await this.begin({ browser, ...props });
    const { enrolment } = inviteEnrolmentSchema.parse(await begun.json());
    const options = await browser.registrationOptions({ context: enrolment });
    return {
      finish: async () => {
        const response = await browser.verifyRegistration(options, {
          createSession: true,
        });
        return { statusCode: response.status, body: await response.json() };
      },
    };
  }

  /** A second person with an account, signed in, who joined Ada's first workspace by invite. */
  async member(email: string): Promise<PasskeyBrowser> {
    const { token } = await this.invite();
    const browser = this.browser();
    const begun = await this.begin({ browser, token, email });
    const { enrolment } = inviteEnrolmentSchema.parse(await begun.json());
    await browser.registerPasskey({ context: enrolment, createSession: true });
    return browser;
  }

  /** A link into a new workspace of Ada's, which nobody else is in. */
  async inviteElsewhere(): Promise<{
    workspaceId: string;
    token: string;
  }> {
    const elsewhere = await this.workspaces.create({
      name: 'Compilers',
      ownerUserId: await this.personId('ada@example.com'),
    });
    await this.switch({ browser: this.ada, workspaceId: elsewhere.id });
    const { token } = await this.invite();
    return { workspaceId: elsewhere.id, token };
  }

  async switch(props: {
    browser: PasskeyBrowser;
    workspaceId: string;
  }): Promise<void> {
    await this.app!.inject({
      method: 'POST',
      url: '/api/workspaces/active',
      headers: {
        origin: passkeyWebOrigin,
        cookie: props.browser.cookieHeader(),
      },
      payload: { workspaceId: props.workspaceId },
    });
  }

  /** Changes every invite behind the product's back, as time or another owner would. */
  async spoil(
    change: Partial<typeof workspaceInviteTable.$inferInsert>,
  ): Promise<void> {
    await this.database.orm.update(workspaceInviteTable).set(change);
  }

  /** Everything a sign-up or a join writes, counted. */
  async written(): Promise<{
    people: number;
    members: number;
    sessions: number;
    passkeys: number;
    spentInvites: number;
  }> {
    const { orm } = this.database;
    const invites = await orm.select().from(workspaceInviteTable);
    return {
      people: await orm.$count(userTable),
      members: await orm.$count(workspaceMemberTable),
      sessions: await orm.$count(sessionTable),
      passkeys: await orm.$count(passkeyTable),
      spentInvites: invites.filter((invite) => invite.usedAt !== null).length,
    };
  }

  /** Runs `work` while Postgres refuses the writes `rule` forbids on `table`. */
  async refusing<Result>(props: {
    table: string;
    rule: string;
    work: () => Promise<Result>;
  }): Promise<Result> {
    const table = sql.identifier(props.table);
    await this.database.orm.execute(
      sql`alter table ${table} add constraint refused_by_test check (${sql.raw(props.rule)}) not valid`,
    );
    try {
      return await props.work();
    } finally {
      await this.database.orm.execute(
        sql`alter table ${table} drop constraint refused_by_test`,
      );
    }
  }

  /**
   * Runs the redemptions at once: the invite's row is held locked until each is waiting on a lock,
   * so all of them have passed their checks before any can spend it.
   */
  async together(redemptions: (() => Promise<Answer>)[]): Promise<Answer[]> {
    const holder = new pg.Client({ connectionString: this.serverUrl });
    await holder.connect();
    try {
      await holder.query('begin');
      await holder.query(
        'select 1 from workspace_invite where used_at is null for update',
      );
      const answers = Promise.all(redemptions.map((redeem) => redeem()));

      await vi.waitFor(
        async () => {
          await holder.query('select pg_stat_clear_snapshot()');
          const waiting = await holder.query(
            "select 1 from pg_stat_activity where datname = current_database() and state = 'active' and wait_event_type = 'Lock'",
          );
          if (waiting.rowCount !== redemptions.length) {
            throw new Error('Not every redemption is waiting yet');
          }
        },
        { timeout: 4000 },
      );
      await holder.query('commit');
      return await answers;
    } finally {
      await holder.end();
    }
  }

  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<InviteDeployment> {
    const url = new URL(props.serverUrl);
    url.pathname = `/${props.name}`;
    return new InviteDeployment({
      database: await MigratedTestDatabase.open(props),
      serverUrl: url.toString(),
    });
  }
}
