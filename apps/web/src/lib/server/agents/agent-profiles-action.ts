import {
  type ActionFailure,
  fail,
  redirect,
  type RequestEvent,
} from '@sveltejs/kit';
import { z } from 'zod';
import {
  type AgentProfile,
  agentProfileNameLimit,
  agentProfilePersonaLimit,
  agentProfilePluginLimit,
} from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import {
  type AgentProfilesClient,
  HttpAgentProfiles,
} from '#lib/api/agent-profiles/agent-profiles.ts';
import { claudeTokensUnavailableCode } from '#lib/api/claude-tokens/claude-token-contracts.ts';
import {
  type ClaudeTokens,
  HttpClaudeTokens,
} from '#lib/api/claude-tokens/claude-tokens.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { AgentProfileBenchEdits } from '#lib/agent-profiles/agent-profile-bench-edits.ts';
import { AgentProfileForms } from '#lib/agent-profiles/agent-profile-forms.ts';
import { AgentProfileView } from '#lib/agent-profiles/agent-profile-view.ts';
import { AgentTokenLoanEdits } from '#lib/agent-profiles/agent-token-loan-edits.ts';
import { BrokenTokenPinError } from '#lib/agent-profiles/broken-token-pin-error.ts';

export const agentProfilesActionPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type AgentProfilesActionProps = z.input<
  typeof agentProfilesActionPropsSchema
>;

export type AgentProfilesActionEvent = Pick<RequestEvent, 'fetch' | 'request'>;

export type AgentProfileActionEvent = AgentProfilesActionEvent & {
  params: { id: string };
};

/** The part of the agent pages a form belongs to, so its refusal shows there. */
export type AgentProfileSection =
  | 'create'
  | 'details'
  | 'persona'
  | 'plugins'
  | 'tokens'
  | 'benches'
  | 'archive';

/** What a form action answers: which part it was for, and why it didn't go through, or `null`. */
export interface AgentProfileResult {
  agent: { section: AgentProfileSection; message: string | null };
}

type Reply = AgentProfileResult | ActionFailure<AgentProfileResult>;

const refusals = new Map<string, string>([
  ['SIGN_IN_REQUIRED', 'Sign in again to change this.'],
  ['AGENT_PROFILE_NOT_FOUND', 'That agent is gone, or isn’t yours.'],
  ['AGENT_PROFILE_NAME_TAKEN', 'You already have an agent with that name.'],
  ['BENCH_NOT_FOUND', 'That bench is gone, or isn’t yours.'],
  ['DEFAULT_BENCH_REQUIRED', 'An agent’s benches need a default among them.'],
  ['CLAUDE_TOKEN_NOT_FOUND', 'That token is gone, or isn’t yours.'],
  [claudeTokensUnavailableCode, 'Claude tokens are unavailable.'],
]);

const unsaved = 'Dash can’t save that.';
const textLimits = `${unsaved} Names take 1 to ${agentProfileNameLimit} characters and personas up to ${agentProfilePersonaLimit.toLocaleString('en-US')}.`;

/** What each part says when Mission Control finds its change invalid. */
const invalidChanges = {
  create: textLimits,
  details: textLimits,
  persona: unsaved,
  plugins: `${unsaved} An agent takes at most ${agentProfilePluginLimit} plugins.`,
  tokens: unsaved,
  benches: unsaved,
  archive: unsaved,
} satisfies Record<AgentProfileSection, string>;

const unreadable = 'That isn’t a change Dash can save.';

/** The form actions of the agent pages, which change agent profiles through Mission Control from the web server. */
export interface AgentProfilesAction {
  /** Creates an agent and opens its page. */
  readonly create: (event: AgentProfilesActionEvent) => Promise<Reply>;
  readonly save: (event: AgentProfileActionEvent) => Promise<Reply>;
  readonly persona: (event: AgentProfileActionEvent) => Promise<Reply>;
  readonly plugin: (event: AgentProfileActionEvent) => Promise<Reply>;
  /** Lends a token to the agent or takes it back. */
  readonly lendToken: (event: AgentProfileActionEvent) => Promise<Reply>;
  /** Pins a token, lending it if needed, or unpins it. A broken token can't be pinned. */
  readonly pinToken: (event: AgentProfileActionEvent) => Promise<Reply>;
  readonly bench: (event: AgentProfileActionEvent) => Promise<Reply>;
  readonly defaultBench: (event: AgentProfileActionEvent) => Promise<Reply>;
  readonly archive: (event: AgentProfileActionEvent) => Promise<Reply>;
}

export class MissionControlAgentProfilesAction implements AgentProfilesAction {
  private readonly apiBaseUrl: string;

  constructor(props: AgentProfilesActionProps) {
    this.apiBaseUrl = agentProfilesActionPropsSchema.parse(props).apiBaseUrl;
  }

  readonly create = async (event: AgentProfilesActionEvent): Promise<Reply> => {
    const form = AgentProfileForms.create(await event.request.formData());
    if (form === null) return this.unreadableForm('create');

    let created: AgentProfile;
    try {
      created = await this.client(event).create({ name: form.name });
    } catch (error) {
      return this.refusal({ error, section: 'create' });
    }
    redirect(303, `/settings/agents/${created.id}`);
  };

  readonly save = async (event: AgentProfileActionEvent): Promise<Reply> => {
    const form = AgentProfileForms.details(await event.request.formData());
    if (form === null) return this.unreadableForm('details');

    return this.apply({
      section: 'details',
      change: () =>
        this.client(event).change({ id: event.params.id, changes: form }),
    });
  };

  readonly persona = async (event: AgentProfileActionEvent): Promise<Reply> => {
    const form = AgentProfileForms.personaEnabled(
      await event.request.formData(),
    );
    if (form === null) return this.unreadableForm('persona');

    return this.apply({
      section: 'persona',
      change: () =>
        this.client(event).change({
          id: event.params.id,
          changes: { personaEnabled: form.enabled },
        }),
    });
  };

  readonly plugin = async (event: AgentProfileActionEvent): Promise<Reply> => {
    const form = AgentProfileForms.plugin(await event.request.formData());
    if (form === null) return this.unreadableForm('plugins');

    const client = this.client(event);
    return this.apply({
      section: 'plugins',
      change: async () => {
        const { plugins } = await client.get({ id: event.params.id });
        const others = plugins.filter((plugin) => plugin !== form.plugin);
        return client.change({
          id: event.params.id,
          changes: {
            plugins: form.enabled ? [...others, form.plugin] : others,
          },
        });
      },
    });
  };

  readonly lendToken = async (
    event: AgentProfileActionEvent,
  ): Promise<Reply> => {
    const form = AgentProfileForms.lendToken(await event.request.formData());
    if (form === null) return this.unreadableForm('tokens');

    const client = this.claudeTokens(event);
    return this.apply({
      section: 'tokens',
      change: async () => {
        const tokens = AgentProfileView.tokenChoices({
          profileId: event.params.id,
          tokens: await client.listTokens(),
        });
        await client.replaceLoans({
          agentProfileId: event.params.id,
          loans: AgentTokenLoanEdits.lend({
            tokens,
            claudeTokenId: form.claudeTokenId,
            lent: form.lent,
          }),
        });
      },
    });
  };

  readonly pinToken = async (
    event: AgentProfileActionEvent,
  ): Promise<Reply> => {
    const form = AgentProfileForms.pinToken(await event.request.formData());
    if (form === null) return this.unreadableForm('tokens');

    const client = this.claudeTokens(event);
    return this.apply({
      section: 'tokens',
      change: async () => {
        const tokens = AgentProfileView.tokenChoices({
          profileId: event.params.id,
          tokens: await client.listTokens(),
        });
        await client.replaceLoans({
          agentProfileId: event.params.id,
          loans: AgentTokenLoanEdits.pin({
            tokens,
            claudeTokenId: form.claudeTokenId,
            pinned: form.pinned,
          }),
        });
      },
    });
  };

  readonly bench = async (event: AgentProfileActionEvent): Promise<Reply> => {
    const form = AgentProfileForms.bench(await event.request.formData());
    if (form === null) return this.unreadableForm('benches');

    const client = this.client(event);
    return this.apply({
      section: 'benches',
      change: async () => {
        const { benches } = await client.get({ id: event.params.id });
        return client.assignBenches({
          id: event.params.id,
          assignment: AgentProfileBenchEdits.assign({
            current: benches,
            benchId: form.benchId,
            assigned: form.assigned,
          }),
        });
      },
    });
  };

  readonly defaultBench = async (
    event: AgentProfileActionEvent,
  ): Promise<Reply> => {
    const form = AgentProfileForms.defaultBench(await event.request.formData());
    if (form === null) return this.unreadableForm('benches');

    const client = this.client(event);
    return this.apply({
      section: 'benches',
      change: async () => {
        const { benches } = await client.get({ id: event.params.id });
        return client.assignBenches({
          id: event.params.id,
          assignment: AgentProfileBenchEdits.makeDefault({
            current: benches,
            benchId: form.benchId,
          }),
        });
      },
    });
  };

  readonly archive = async (event: AgentProfileActionEvent): Promise<Reply> => {
    const form = AgentProfileForms.archive(await event.request.formData());
    if (form === null) return this.unreadableForm('archive');

    return this.apply({
      section: 'archive',
      change: () =>
        this.client(event).setArchived({
          id: event.params.id,
          archived: form.archived,
        }),
    });
  };

  private client(event: AgentProfilesActionEvent): AgentProfilesClient {
    return new HttpAgentProfiles({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
  }

  private claudeTokens(event: AgentProfilesActionEvent): ClaudeTokens {
    return new HttpClaudeTokens({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
  }

  private async apply(props: {
    section: AgentProfileSection;
    change: () => Promise<AgentProfile | void>;
  }): Promise<Reply> {
    try {
      await props.change();
      return { agent: { section: props.section, message: null } };
    } catch (error) {
      return this.refusal({ error, section: props.section });
    }
  }

  private unreadableForm(section: AgentProfileSection): Reply {
    return fail(400, { agent: { section, message: unreadable } });
  }

  private refusal(props: {
    error: unknown;
    section: AgentProfileSection;
  }): Reply {
    if (props.error instanceof BrokenTokenPinError) {
      return fail(409, {
        agent: {
          section: props.section,
          message: 'A broken token can’t be pinned.',
        },
      });
    }
    const refused =
      props.error instanceof MissionControlError ? props.error : null;

    const known =
      refused?.code === 'FST_ERR_VALIDATION'
        ? invalidChanges[props.section]
        : refusals.get(refused?.code ?? '');
    if (known === undefined) {
      console.warn(
        `Mission Control did not save the agent profile: ${String(props.error)}`,
      );
    }

    const status = refused?.status ?? 502;
    return fail(status >= 400 && status < 600 ? status : 502, {
      agent: {
        section: props.section,
        message: known ?? 'Mission Control didn’t save that. Try again.',
      },
    });
  }
}
