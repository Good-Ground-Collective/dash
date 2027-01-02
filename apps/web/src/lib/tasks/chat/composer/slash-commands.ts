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
  commands: z
    .array(z.custom<SlashCommand>())
    .transform((commands) =>
      commands.filter(
        (command, at) =>
          commands.findIndex(({ name }) => name === command.name) === at,
      ),
    )
    .describe(
      'The commands as reported. A name reported again is dropped, so each name is held once.',
    ),
});

export type SlashCommandsProps = z.input<typeof slashCommandsPropsSchema>;

/** The commands of one chat, matched against what the owner typed after the `/`. */
export class SlashCommands {
  private readonly commands: readonly SlashCommand[];

  constructor(props: SlashCommandsProps) {
    this.commands = slashCommandsPropsSchema.parse(props).commands;
  }

  /**
   * The commands with `typed` in their name or an alias, whatever its case. A command named
   * `typed` comes first, then the other names that start with it, then the rest. Within each of
   * the three groups the commands keep their order.
   */
  matching(typed: string): readonly SlashMatch[] {
    const sought = SlashCommands.foldCase(typed);

    return this.commands
      .map((command) => SlashCommands.matchOf(command, sought))
      .filter((match) => match !== null)
      .toSorted((a, b) => SlashCommands.rankOf(a) - SlashCommands.rankOf(b));
  }

  /** Whether `typed` is exactly the name or an alias of a command that takes no argument. */
  isWholeCommand(typed: string): boolean {
    return this.commands.some((command) =>
      SlashCommands.isWhole(command, typed),
    );
  }

  /** Whether `typed` is exactly `command`'s name or alias, and `command` takes no argument. */
  static isWhole(command: SlashCommand, typed: string): boolean {
    const { name, aliases, argumentHint } = command;
    return argumentHint === '' && [name, ...aliases].includes(typed);
  }

  private static matchOf(
    command: SlashCommand,
    sought: string,
  ): SlashMatch | null {
    const indexIn = (word: string) =>
      SlashCommands.foldCase(word).indexOf(sought);

    const inName = indexIn(command.name);
    if (inName !== -1) {
      const end = inName + sought.length;
      return { command, in: 'name', start: inName, end };
    }

    const alias = command.aliases.find((word) => indexIn(word) !== -1);
    if (alias === undefined) return null;
    const start = indexIn(alias);
    return { command, in: 'alias', alias, start, end: start + sought.length };
  }

  /**
   * `word` in lower case, as long as `word`, so a position in one is the same position in the
   * other. A character whose lower case has another length stays as it is.
   */
  private static foldCase(word: string): string {
    return Array.from(word, (character) => {
      const lower = character.toLowerCase();
      return lower.length === character.length ? lower : character;
    }).join('');
  }

  /** Lower sorts higher: 0 for the whole name, 1 for the start of a name, 2 for the rest. */
  private static rankOf(match: SlashMatch): number {
    if (!SlashCommands.isNamePrefix(match)) return 2;
    return match.end === match.command.name.length ? 0 : 1;
  }

  private static isNamePrefix(match: SlashMatch): boolean {
    return match.in === 'name' && match.start === 0;
  }
}
