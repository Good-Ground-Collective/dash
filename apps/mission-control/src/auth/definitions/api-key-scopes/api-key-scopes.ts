import { z } from 'zod';

/** Coarse permission statements an API key carries, written `<resource>:<action>`. Add one when a feature needs it, and label it in the web app's service account wording. */
export const apiKeyScopeSchema = z.enum([
  'heartbeat:write',
  'telemetry:write',
  'bench:harness-update',
  'bench:tasks',
  'artifact:serve',
  'artifact:render',
]);

export type ApiKeyScope = z.infer<typeof apiKeyScopeSchema>;

/** Scopes a person can only grant by approving a bench's pairing, never when creating a service account. */
export const pairingOnlyScopeSchema = apiKeyScopeSchema.extract([
  'bench:harness-update',
  'bench:tasks',
]);

/** The scopes a bench's keys get when it pairs: what a daemon reports with, and nothing a person mints a service account for. */
export const pairedBenchScopeSchema = apiKeyScopeSchema.extract([
  'heartbeat:write',
  'telemetry:write',
]);

/** The scopes the service account dialog may offer. */
export const selectableApiKeyScopeSchema = apiKeyScopeSchema.exclude(
  pairingOnlyScopeSchema.options,
);

export type SelectableApiKeyScope = z.infer<typeof selectableApiKeyScopeSchema>;

/** Scopes as stored on an account. Ones the enum no longer knows are dropped, so a retired scope grants nothing and the account stays readable. */
export const storedApiKeyScopesSchema = z
  .array(z.string())
  .transform((values) =>
    values.flatMap((value) => {
      const known = apiKeyScopeSchema.safeParse(value);
      return known.success ? [known.data] : [];
    }),
  );

/** Better Auth's permission statements: actions per resource. */
export type ApiKeyStatements = Record<string, string[]>;

export interface ApiKeyScopeRegistry {
  /** All scopes, in the order the UI lists them. */
  readonly all: readonly ApiKeyScope[];
  /** The scopes a person may choose when creating a service account. */
  readonly selectable: readonly SelectableApiKeyScope[];
  /** What a paired bench's keys may do: heartbeats and telemetry, plus harness updates only when `harnessUpdate` is set and research tasks only when `tasks` is set. Serving or rendering artifacts is never among them. */
  forPairedBench(props: {
    harnessUpdate: boolean;
    tasks: boolean;
  }): ApiKeyScope[];
  /** Scopes as the statements the api-key plugin stores. */
  toStatements(scopes: readonly ApiKeyScope[]): ApiKeyStatements;
  /** The known scopes in stored statements. Unknown statements are dropped, so a retired scope grants nothing. */
  fromStatements(statements: ApiKeyStatements | null): ApiKeyScope[];
}

export class RegisteredApiKeyScopes implements ApiKeyScopeRegistry {
  readonly all: readonly ApiKeyScope[] = apiKeyScopeSchema.options;
  readonly selectable: readonly SelectableApiKeyScope[] =
    selectableApiKeyScopeSchema.options;

  forPairedBench(props: {
    harnessUpdate: boolean;
    tasks: boolean;
  }): ApiKeyScope[] {
    return [
      ...pairedBenchScopeSchema.options,
      ...(props.harnessUpdate ? (['bench:harness-update'] as const) : []),
      ...(props.tasks ? (['bench:tasks'] as const) : []),
    ];
  }

  toStatements(scopes: readonly ApiKeyScope[]): ApiKeyStatements {
    const actions = new Map<string, string[]>();
    for (const scope of new Set(scopes)) {
      const [resource = '', action = ''] = scope.split(':');
      actions.set(resource, [...(actions.get(resource) ?? []), action]);
    }
    return Object.fromEntries(actions);
  }

  fromStatements(statements: ApiKeyStatements | null): ApiKeyScope[] {
    const granted = new Set(
      Object.entries(statements ?? {}).flatMap(([resource, actions]) =>
        actions.map((action) => `${resource}:${action}`),
      ),
    );
    return this.all.filter((scope) => granted.has(scope));
  }
}

export const apiKeyScopes: ApiKeyScopeRegistry = new RegisteredApiKeyScopes();
