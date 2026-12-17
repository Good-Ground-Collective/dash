import { artifactUsage } from '#src/cli/artifact/artifact-command.js';

/** `dash-hooks --help`: lists what the command does and how to run each subcommand a person or agent runs by hand. */
export class HelpCommand {
  static main(): void {
    process.stdout.write(
      `Usage: dash-hooks <hook-event> [--harness claude-code|codex]
       dash-hooks relay
       dash-hooks tee
       dash-hooks mcp
         runs the Dash tool server (ask_human, get_answer, publish_artifact) over stdio for Claude Code to start
       dash-hooks away [on|off]
       dash-hooks await <questionId> [--timeout <seconds>]
         exits 0 answered, 2 timed out, 3 bad arguments, 4 withdrawn or cancelled, 5 refused by Dash, 1 failed
       ${artifactUsage.replaceAll('\n', '\n       ')}

A hook event is a Claude Code or Codex hook name such as pre-tool-use; harnesses run those, not people.
`,
    );
  }
}
