import type { SlashCommand } from '#lib/tasks/chat/composer/slash-commands.ts';

/** Commands a chat might report, named for what the tests need of them. */
export class ChatCommands {
  static of(
    name: string,
    extra: Partial<Omit<SlashCommand, 'name'>> = {},
  ): SlashCommand {
    return {
      name,
      description: `Runs ${name}.`,
      argumentHint: '',
      aliases: [],
      ...extra,
    };
  }
}
