import type { FieldProblem } from '@good-ground-collective/agentic-communication-standards';

/** What a tool hands back: its output, or an error the agent can read and act on. */
export type ToolReply<Output> =
  | {
      content: [{ type: 'text'; text: string }];
      structuredContent: Output;
    }
  | { content: [{ type: 'text'; text: string }]; isError: true };

/** Builds the replies every tool shares. */
export class ToolReplies {
  static ok<Output>(props: {
    text: string;
    output: Output;
  }): ToolReply<Output> {
    return {
      content: [{ type: 'text', text: props.text }],
      structuredContent: props.output,
    };
  }

  static failure(text: string): ToolReply<never> {
    return { content: [{ type: 'text', text }], isError: true };
  }

  /** One line per problem, so the agent can fix them all and call again. */
  static refusal(props: {
    tool: string;
    problems: FieldProblem[];
  }): ToolReply<never> {
    const lines = props.problems.map(
      ({ path, message }) =>
        `- ${path === '' ? '(whole call)' : path}: ${message}`,
    );

    return ToolReplies.failure(
      `${props.tool} was not run, so nothing was changed. Fix every problem below, then call it again.\n${lines.join('\n')}`,
    );
  }
}
