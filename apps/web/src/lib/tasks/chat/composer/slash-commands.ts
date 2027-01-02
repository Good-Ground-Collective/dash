import { z } from 'zod';

/** A command or skill a chat can run, as its session reports it. */
export interface SlashCommand {
  /** What is typed after the `/`. */
  name: string;
  description: string;
  /** What the command expects after its name. Empty when it takes no argument. */
  argumentHint: string;
  /** Other words that run the same command, without the `/`. */
  aliases: readonly string[];
}

/**
 * A command the typed text was found in. `start` and `end` bound the part that matched, as
 * positions in the command's name or in `alias`.
 */
export type SlashMatch = {
  command: SlashCommand;
  start: number;
  end: number;
} & ({ in: 'name' } | { in: 'alias'; alias: string });

export const slashCommandsPropsSchema = z.object({
  commands: z.array(z.custom<SlashCommand>()),
});

export type SlashCommandsProps = z.input<typeof slashCommandsPropsSchema>;

/** The commands of one chat, matched against what the owner typed after the `/`. */
export class SlashCommands {
  private readonly commands: readonly SlashCommand[];

  constructor(props: SlashCommandsProps) {
    this.commands = slashCommandsPropsSchema.parse(props).commands;
  }

  /**
   * The commands with `typed` in their name or an alias, whatever its case. Those whose name
   * starts with it come first. Within each of the two groups the commands keep their order.
   */
  matching(typed: string): readonly SlashMatch[] {
    return this.commands
      .map((command) => SlashCommands.matchOf(command, typed.toLowerCase()))
      .filter((match) => match !== null)
      .toSorted(
        (a, b) =>
          Number(SlashCommands.startsName(b)) -
          Number(SlashCommands.startsName(a)),
      );
  }

  /** Whether `typed` is exactly the name or an alias of a command that takes no argument. */
  isWholeCommand(typed: string): boolean {
    return this.commands.some(
      ({ name, aliases, argumentHint }) =>
        argumentHint === '' && [name, ...aliases].includes(typed),
    );
  }

  private static matchOf(
    command: SlashCommand,
    sought: string,
  ): SlashMatch | null {
    const holds = (word: string) => word.toLowerCase().includes(sought);
    const startIn = (word: string) => word.toLowerCase().indexOf(sought);

    if (holds(command.name)) {
      const start = startIn(command.name);
      return { command, in: 'name', start, end: start + sought.length };
    }

    const alias = command.aliases.find(holds);
    if (alias === undefined) return null;
    const start = startIn(alias);
    return { command, in: 'alias', alias, start, end: start + sought.length };
  }

  private static startsName(match: SlashMatch): boolean {
    return match.in === 'name' && match.start === 0;
  }
}
