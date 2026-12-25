import { type ActionFailure, fail } from '@sveltejs/kit';
import { z } from 'zod';
import type {
  AgentProfile,
  GithubAppPermission,
} from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import {
  type AgentProfilesClient,
  HttpAgentProfiles,
} from '#lib/api/agent-profiles/agent-profiles.ts';
import { GithubAppRejectedError } from '#lib/api/agent-profiles/github-app-rejected-error.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { AgentProfileForms } from '#lib/agent-profiles/agent-profile-forms.ts';
import { IdentityWording } from '#lib/agent-profiles/identity-wording.ts';
import type { AgentProfileActionEvent } from '#lib/server/agents/agent-profiles-action.ts';
import { MissionControlRefusal } from '#lib/server/agents/mission-control-refusal.ts';

export const agentIdentityActionPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type AgentIdentityActionProps = z.input<
  typeof agentIdentityActionPropsSchema
>;

export type AgentIdentityIntent = 'connect' | 'disconnect';

/** What an identity form answers. It never carries anything that was submitted. */
export interface AgentIdentityResult {
  identity: {
    intent: AgentIdentityIntent;
    /** Why the change didn’t go through, or `null`. */
    message: string | null;
    missingPermissions: GithubAppPermission[];
  };
}

type Reply = AgentIdentityResult | ActionFailure<AgentIdentityResult>;

const refusals = new Map<string, string>([
  ['AGENT_IDENTITY_UNAVAILABLE', 'Agent identities are off on this server.'],
  ['GITHUB_UNREACHABLE', 'GitHub couldn’t check the App. Try again.'],
  ['FST_ERR_VALIDATION', 'Check the App id, slug, installation id and key.'],
  ['GITHUB_APP_REJECTED', IdentityWording.refusal('unrecognised')],
  [
    'WORKSPACE_PERMISSION_DENIED',
    'You don’t have permission to manage connections.',
  ],
]);

const incomplete = 'Fill in every field.';

/** The form actions of an agent page’s Identity section. */
export interface AgentIdentityAction {
  readonly connectGithubApp: (event: AgentProfileActionEvent) => Promise<Reply>;
  readonly disconnectGithubApp: (
    event: AgentProfileActionEvent,
  ) => Promise<Reply>;
}

export class MissionControlAgentIdentityAction implements AgentIdentityAction {
  private readonly apiBaseUrl: string;

  constructor(props: AgentIdentityActionProps) {
    this.apiBaseUrl = agentIdentityActionPropsSchema.parse(props).apiBaseUrl;
  }

  readonly connectGithubApp = async (
    event: AgentProfileActionEvent,
  ): Promise<Reply> => {
    const app = AgentProfileForms.githubApp(await event.request.formData());
    if (app === null) {
      return this.refused({
        status: 400,
        intent: 'connect',
        message: incomplete,
      });
    }

    return this.apply({
      intent: 'connect',
      change: () =>
        this.client(event).connectGithubApp({ id: event.params.id, app }),
    });
  };

  readonly disconnectGithubApp = (
    event: AgentProfileActionEvent,
  ): Promise<Reply> =>
    this.apply({
      intent: 'disconnect',
      change: () =>
        this.client(event).disconnectGithubApp({ id: event.params.id }),
    });

  private client(event: AgentProfileActionEvent): AgentProfilesClient {
    return new HttpAgentProfiles({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
  }

  private async apply(props: {
    intent: AgentIdentityIntent;
    change: () => Promise<AgentProfile>;
  }): Promise<Reply> {
    try {
      await props.change();
      return {
        identity: {
          intent: props.intent,
          message: null,
          missingPermissions: [],
        },
      };
    } catch (error) {
      return this.failure({ error, intent: props.intent });
    }
  }

  private failure(props: {
    error: unknown;
    intent: AgentIdentityIntent;
  }): Reply {
    const { error, intent } = props;
    if (error instanceof GithubAppRejectedError) {
      const { reason, missingPermissions } = error.rejection;
      return this.refused({
        status: 422,
        intent,
        message: IdentityWording.refusal(reason),
        missingPermissions,
      });
    }

    return this.refused({
      ...MissionControlRefusal.of({
        error,
        refusals,
        failure: `did not ${intent} the GitHub App`,
      }),
      intent,
    });
  }

  private refused(props: {
    status: number;
    intent: AgentIdentityIntent;
    message: string;
    missingPermissions?: GithubAppPermission[];
  }): Reply {
    return fail(props.status, {
      identity: {
        intent: props.intent,
        message: props.message,
        missingPermissions: props.missingPermissions ?? [],
      },
    });
  }
}
