import { untrack } from 'svelte';
import { z } from 'zod';
import {
  ChatEnterKey,
  type ChatKeyPress,
} from '#lib/tasks/chat/chat-enter-key.ts';
import type { SlashCommand } from '#lib/api/tasks/task-chat-contracts.ts';
import {
  SlashCommands,
  type SlashMatch,
} from '#lib/tasks/chat/composer/slash-commands.ts';

/** What is in the message box, and where its cursor is. */
export interface SlashDraft {
  text: string;
  cursor: number;
}

/** What the list did with a key press it took. */
export type SlashMenuPress =
  | { kind: 'moved' }
  | { kind: 'dismissed' }
  | { kind: 'inserted'; draft: SlashDraft };

export const slashMenuSveltePropsSchema = z.object({
  commands: z
    .custom<() => readonly SlashCommand[]>((value) => value instanceof Function)
    .describe(
      'Reads the commands the chat has now, which can arrive or change while it is open.',
    ),
});

export type SlashMenuSvelteProps = z.input<typeof slashMenuSveltePropsSchema>;

/**
 * The list of commands over the message box: what it shows, which row is highlighted, and what a
 * key press does to it. It is open while the message starts with `/`, the cursor is in that first
 * word past the `/`, something matches, and Escape has not closed it since the text last changed.
 * Read the properties inside a reactive scope.
 */
export class SlashMenuSvelte {
  private readonly commands: () => readonly SlashCommand[];
  private draft = $state.raw<SlashDraft>({ text: '', cursor: 0 });
  private chosen = $state<string | undefined>(undefined);
  private dismissed = $state(false);

  constructor(props: SlashMenuSvelteProps) {
    this.commands = slashMenuSveltePropsSchema.parse(props).commands;
  }

  /** The rows of the list, none while it is closed. */
  get matches(): readonly SlashMatch[] {
    const typed = this.typed;
    if (typed === null || this.dismissed) return [];
    return this.slashCommands.matching(typed);
  }

  get open(): boolean {
    return this.matches.length > 0;
  }

  /**
   * The position of the highlighted row in `matches`, or `null` while the list is closed. It is the
   * row Up or Down chose since the text last changed, while that command is still listed. Failing
   * that, it is the command whose name is exactly the word after the `/`, or else the first with
   * that word exactly as an alias, whether or not it takes an argument. Failing both, it is the
   * first row.
   */
  get highlighted(): number | null {
    const matches = this.matches;
    return matches.length === 0 ? null : this.rowIn(matches);
  }

  private get slashCommands(): SlashCommands {
    return new SlashCommands({ commands: [...this.commands()] });
  }

  /** What follows the `/` in the first word, or `null` when the cursor is not in that word. */
  private get typed(): string | null {
    const { text, cursor } = this.draft;
    const word = /^\/\S*/.exec(text)?.[0];
    if (word === undefined || cursor < 1 || cursor > word.length) return null;
    return word.slice(1);
  }

  /**
   * Takes in the box's text and cursor. New text forgets the row Up or Down chose, so the highlight
   * is placed as for an untouched list, and reopens a dismissed list. An effect that calls this
   * does not come to depend on the menu's state.
   */
  follow(draft: SlashDraft): void {
    if (draft.text !== untrack(() => this.draft.text)) {
      this.chosen = undefined;
      this.dismissed = false;
    }
    this.draft = { text: draft.text, cursor: draft.cursor };
  }

  /**
   * Up and Down move the highlight from where `highlighted` puts it, round from either end. Tab
   * inserts the highlighted command. So does Enter, except when the word after the `/` is exactly
   * that command's name or an alias and it takes no argument. Escape closes the list. `null` means
   * the box keeps the press: that Enter, to send, and also any press while the list is closed, one
   * with a modifier held, one made while a word is still being composed, and any other key.
   */
  press(press: ChatKeyPress): SlashMenuPress | null {
    const typed = this.typed;
    if (typed === null || SlashMenuSvelte.isLeftToBox(press)) return null;
    const matches = this.matches;
    const row = this.rowIn(matches);
    const match = matches[row];
    if (match === undefined) return null;

    switch (press.key) {
      case 'ArrowUp':
        return this.move(matches, row - 1);
      case 'ArrowDown':
        return this.move(matches, row + 1);
      case 'Escape':
        this.dismissed = true;
        return { kind: 'dismissed' };
      case 'Tab':
        return this.insertMatch(match);
      case 'Enter':
        return SlashCommands.isWhole(match.command, typed)
          ? null
          : this.insertMatch(match);
      default:
        return null;
    }
  }

  /** Puts `/name ` in place of the first word, with the cursor after it. */
  insert(command: SlashCommand): SlashDraft {
    const start = `/${command.name} `;
    const rest = this.draft.text.replace(/^\S* ?/, '');
    const draft = { text: `${start}${rest}`, cursor: start.length };
    this.follow(draft);
    return draft;
  }

  /** The position in `matches` of the row `highlighted` describes. */
  private rowIn(matches: readonly SlashMatch[]): number {
    const typed = this.typed;
    const preferred: ((command: SlashCommand) => boolean)[] = [
      ({ name }) => name === this.chosen,
      ({ name }) => name === typed,
      ({ aliases }) => aliases.some((alias) => alias === typed),
    ];

    const rows = preferred.map((isPreferred) =>
      matches.findIndex(({ command }) => isPreferred(command)),
    );
    return rows.find((row) => row !== -1) ?? 0;
  }

  private move(matches: readonly SlashMatch[], row: number): SlashMenuPress {
    const wrapped = (row + matches.length) % matches.length;
    this.chosen = matches[wrapped]?.command.name;
    return { kind: 'moved' };
  }

  private insertMatch({ command }: SlashMatch): SlashMenuPress {
    return { kind: 'inserted', draft: this.insert(command) };
  }

  private static isLeftToBox(press: ChatKeyPress): boolean {
    return (
      ChatEnterKey.isComposing(press) ||
      press.shiftKey ||
      press.altKey ||
      press.ctrlKey ||
      press.metaKey
    );
  }
}
