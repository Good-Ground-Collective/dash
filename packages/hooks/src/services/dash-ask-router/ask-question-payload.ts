import type { z } from 'zod';

import type { hookInputSchema } from '#src/contracts/hook-input.js';
import type { AskedQuestions } from '#src/services/dash-ask-router/asked-questions-schema.js';
import type { MissionLinkValues } from '#src/services/mission-scope/mission-links.js';
import { WorkspaceProbe } from '#src/services/workspace-probe/workspace-probe.js';

/** The `agent.question` payload for a plain `AskUserQuestion` the hook routes to Dash. */
export class AskQuestionPayload {
  static of(props: {
    input: z.output<typeof hookInputSchema>;
    asked: AskedQuestions;
    mission: MissionLinkValues;
  }) {
    const { input, asked } = props;
    const workspace = WorkspaceProbe.describe(input.cwd);
    const where =
      workspace?.repository === undefined
        ? ''
        : ` in ${workspace.repository}${workspace.branch === undefined ? '' : ` on branch ${workspace.branch}`}`;

    return {
      sessionId: input.sessionId,
      agentId: input.agentId,
      harness: 'claude-code',
      links: AskQuestionPayload.links(workspace, props.mission),
      context: `A Claude Code session working${where} is stopped on this question and continues as soon as it is answered.`,
      questions: asked.map((item) => ({
        question: item.question,
        header: item.header,
        multiSelect: item.multiSelect,
        options: item.options.map((option) => ({
          label: option.label,
          description: option.description,
          preview: option.preview,
        })),
      })),
      blocking: true,
      toolUseId: input.toolUseId,
    };
  }

  private static links(
    workspace: ReturnType<typeof WorkspaceProbe.describe>,
    mission: MissionLinkValues,
  ) {
    const links = {
      repository: workspace?.repository,
      branch: workspace?.branch,
      epic: mission.epic,
      initiative: mission.initiative,
    };

    return Object.values(links).some((value) => value !== undefined)
      ? links
      : undefined;
  }
}
