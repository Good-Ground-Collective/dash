import { z } from 'zod';
import { jsonTextSchema } from '#lib/api/mission-control-endpoint.ts';
import type { AgentProfile } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import { claudeTokenSchema } from '#lib/api/claude-tokens/claude-token-contracts.ts';
import type { AgentProfileActionEvent } from '#lib/server/agents/agent-profiles-action.ts';

export const agentId = 'a0000000-0000-4000-8000-000000000001';

const reviewer: AgentProfile = {
  id: agentId,
  name: 'Reviewer',
  persona: '',
  personaEnabled: true,
  plugins: [],
  benches: [
    { benchId: 'studio', benchName: 'Studio Mac', isDefault: true },
    { benchId: 'mini', benchName: 'Mac mini', isDefault: false },
    { benchId: 'tower', benchName: 'Tower', isDefault: false },
  ],
  githubApp: null,
  archivedAt: null,
};

const postPropsSchema = z.object({
  fields: z.record(z.string(), z.string()),
  tokens: z.array(claudeTokenSchema).default([]),
  answer: z
    .custom<() => Response | Promise<Response>>(
      (value) => value instanceof Function,
    )
    .optional(),
});

/**
 * One form post, with Mission Control answering reads with the agent, or with `tokens` when they
 * are asked for, and changes with `answer`.
 */
export class AgentProfilePost {
  readonly sent: { method: string; body: unknown }[] = [];

  private readonly props: z.output<typeof postPropsSchema>;

  constructor(props: z.input<typeof postPropsSchema>) {
    this.props = postPropsSchema.parse(props);
  }

  get event(): AgentProfileActionEvent {
    const form = new FormData();
    for (const [name, value] of Object.entries(this.props.fields)) {
      form.set(name, value);
    }
    return {
      params: { id: agentId },
      request: new Request('http://localhost/?/change', {
        method: 'POST',
        body: form,
      }),
      fetch: async (input, init) => {
        const method = init?.method ?? 'GET';
        const sentBody = jsonTextSchema.safeParse(init?.body);
        this.sent.push({
          method,
          body: sentBody.success ? sentBody.data : null,
        });
        const onTokens = String(input).endsWith('/claude-tokens');
        if (method === 'GET') {
          return Response.json(
            onTokens ? { tokens: this.props.tokens } : reviewer,
          );
        }
        return (
          this.props.answer?.() ??
          Response.json(onTokens ? { tokens: [] } : reviewer)
        );
      },
    };
  }

  static refused(props: {
    fields: Record<string, string>;
    status: number;
    code: string;
  }): AgentProfilePost {
    return new AgentProfilePost({
      fields: props.fields,
      answer: () =>
        Response.json({ code: props.code }, { status: props.status }),
    });
  }
}
