import { artifactUsage } from '#src/cli/artifact-command.js';

/** `dash-hooks --help`: lists what the command does and how to run each subcommand a person or agent runs by hand. */
export class HelpCommand {
  static main(): void {
    process.stdout.write(
      `Usage: dash-hooks <hook-event> [--harness claude-code|codex]
       dash-hooks relay
       dash-hooks tee
       dash-hooks away [on|off]
       dash-hooks await <questionId> [--timeout <seconds>]
       ${artifactUsage.replaceAll('\n', '\n       ')}

A hook event is a Claude Code or Codex hook name such as pre-tool-use; harnesses run those, not people.
`,
    );
  }
}
