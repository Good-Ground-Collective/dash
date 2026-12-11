import {
  agentQuestion,
  type AgentQuestion,
} from '@good-ground-collective/agentic-communication-standards';

import { OrderedEnvelopeId } from '#src/services/ordered-envelope-id/ordered-envelope-id.js';
import { PermissionLabels } from '#src/services/permission-router/question/permission-labels.js';
import type { ToolCallInput } from '#src/services/permission-router/tool-call/tool-call-input.js';
import { WorkspaceProbe } from '#src/services/workspace-probe/workspace-probe.js';

/** Builds the `agent.question` for a permission request: its one question offers "Allow once" and "Deny", and its `permission` block carries what the person approves. */
export class PermissionQuestion {
  static build(props: {
    call: ToolCallInput;
    command: string;
    now: Date;
    waitMs: number;
  }): AgentQuestion {
    const { call, now } = props;
    const workspace = WorkspaceProbe.describe(call.cwd);
    const where =
      workspace?.repository === undefined
        ? ''
        : ` in ${workspace.repository}${workspace.branch === undefined ? '' : ` on branch ${workspace.branch}`}`;

    const permission: NonNullable<AgentQuestion['payload']['permission']> = {
      tool: call.toolName.slice(0, 200),
      command: props.command,
      cwd: call.cwd.slice(0, 4096),
      expiresAt: new Date(now.getTime() + props.waitMs).toISOString(),
    };
    if (call.reason !== undefined) {
      permission.reason = call.reason.slice(0, 2000);
    }

    return agentQuestion.schema.parse({
      schemaVersion: agentQuestion.version,
      kind: agentQuestion.kind,
      id: OrderedEnvelopeId.at(now.getTime()),
      emittedAt: now.toISOString(),
      payload: {
        sessionId: call.sessionId,
        agentId: call.agentId,
        harness: 'claude-code',
        links:
          workspace?.repository === undefined
            ? undefined
            : { repository: workspace.repository, branch: workspace.branch },
        context: `A Claude Code session working${where} is stopped on a permission prompt. It continues as soon as you decide, and the prompt returns to its terminal if you do not.`,
        questions: [
          {
            question: `Allow ${call.toolName.slice(0, 200)}?`,
            header: 'Permission',
            multiSelect: false,
            options: [
              {
                label: PermissionLabels.ALLOW,
                description: 'Run it this once. No permission setting changes.',
              },
              {
                label: PermissionLabels.DENY,
                description: 'Refuse it. The agent is told it was denied.',
              },
            ],
          },
        ],
        blocking: true,
        permission,
      },
    });
  }
}
