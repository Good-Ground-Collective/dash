import { z } from 'zod';

export const agentProfileNameLimit = 100;
export const agentProfilePersonaLimit = 8000;
export const agentProfilePluginLimit = 50;

export const assignedBenchSchema = z.object({
  benchId: z.string().describe('The bench’s service account id.'),
  benchName: z.string(),
  isDefault: z.boolean(),
});

/** The GitHub App an agent acts as. Its private key is never read back. */
export const agentGithubAppSchema = z.object({
  appId: z.string(),
  slug: z.string(),
  installationId: z.string(),
  botLogin: z.string().describe('The login the agent acts as on GitHub.'),
  checkedAt: z.iso.datetime({ offset: true }),
  broken: z
    .object({ at: z.iso.datetime({ offset: true }), reason: z.string() })
    .nullable()
    .describe('Set once GitHub refuses the App, until it is connected again.'),
});

export const githubAppPermissionSchema = z.object({
  permission: z.string().describe('GitHub’s own name, such as `issues`.'),
  access: z.enum(['read', 'write']),
});

/** `unrecognised` stands for a reason Mission Control gives that Dash doesn't know yet. */
type GithubAppRejectionReason =
  | 'keyMismatch'
  | 'installationNotFound'
  | 'suspended'
  | 'missingPermissions'
  | 'unrecognised';

const rejectionReasons = new Map<string, GithubAppRejectionReason>([
  ['key_mismatch', 'keyMismatch'],
  ['installation_not_found', 'installationNotFound'],
  ['suspended', 'suspended'],
  ['missing_permissions', 'missingPermissions'],
]);

/** The 422 body of `PUT /api/agent-profiles/:id/github-app`. */
export const githubAppRejectionSchema = z
  .object({
    code: z.literal('GITHUB_APP_REJECTED'),
    reason: z.string(),
    missing: z.array(githubAppPermissionSchema),
  })
  .transform(({ reason, missing }) => ({
    reason: rejectionReasons.get(reason) ?? 'unrecognised',
    missingPermissions: missing,
  }));

export const agentProfileSchema = z.object({
  id: z.string(),
  name: z.string(),
  persona: z.string(),
  personaEnabled: z.boolean(),
  plugins: z.array(z.string()).describe('`name@marketplace` ids.'),
  benches: z.array(assignedBenchSchema),
  githubApp: agentGithubAppSchema.nullable(),
  archivedAt: z.iso.datetime({ offset: true }).nullable(),
});

/** `GET /api/agent-profiles` on Mission Control. */
export const agentProfileListSchema = z.object({
  profiles: z.array(agentProfileSchema),
});

export type AssignedBench = z.infer<typeof assignedBenchSchema>;
export type AgentProfile = z.infer<typeof agentProfileSchema>;
export type AgentGithubApp = z.infer<typeof agentGithubAppSchema>;
export type GithubAppPermission = z.infer<typeof githubAppPermissionSchema>;
export type GithubAppRejection = z.infer<typeof githubAppRejectionSchema>;

/** What connecting a GitHub App takes. `privateKey` is the App's PEM. */
export interface AgentGithubAppConnection {
  appId: string;
  slug: string;
  installationId: string;
  privateKey: string;
}

export interface AgentProfileChanges {
  name?: string;
  persona?: string;
  personaEnabled?: boolean;
  plugins?: string[];
}

/** Every bench the agent may run on. `defaultBenchId` is one of them, or `null` when there are none. */
export interface AgentProfileBenchAssignment {
  benches: { benchId: string }[];
  defaultBenchId: string | null;
}
