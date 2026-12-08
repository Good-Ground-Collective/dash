import { posix } from 'node:path';

import { z } from 'zod';

import {
  type MissionKind,
  missionKindSchema,
} from '#src/services/mission-scope/mission-scope-record.js';

/**
 * What a session's shell command did to its mission: began one over an epic or initiative, in the
 * directory the start ran in, or ended it.
 */
export type MissionCommandAction =
  | { verb: 'start'; kind: MissionKind; id: string; directory: string }
  | { verb: 'stop' };

/** Where a command runs: the session's directory when it began, and the home directory `~` means. */
export interface MissionCommandContext {
  cwd: string;
  home: string;
}

/** One simple command read from a shell line: its words and the operator that ended it. */
interface SimpleCommand {
  words: string[];
  /** `&&`, `||`, `<<`, `;`, `|`, `&`, `<`, `>`, `#` (a comment), a newline, or `''` at the end. */
  operator: string;
  /** Where the next command begins in the source. */
  end: number;
}

const packageName = '@good-ground-collective/flight-rules';
const environmentAssignmentPattern = /^[A-Za-z_]\w*=/;
const missionIdSchema = z.string().regex(/^[\w./:-]+$/);
const unreadableTerminators = new Set(['<<', '\n']);
const operatorCharacters = ';|&<>';

/** Recognises a `flight-rules mission start|stop` that is the first command of a shell line. */
export class MissionCommand {
  /**
   * The mission action the command carries, or `undefined` when the line does not begin with a
   * mission invocation, optionally after a single leading `cd <dir> &&`. Whatever follows the
   * invocation is allowed: redirections, a pipe, `;`, `&&`, `||`, `&` and further commands, or a
   * trailing comment. Anything before it makes the line unreadable, as do a subshell, substitution,
   * backslash, heredoc or newline met while reading it. A start carries the directory it runs in:
   * the `cd` target, or the context's `cwd` when there is no `cd`.
   */
  static parse(
    command: string | undefined,
    context: MissionCommandContext,
  ): MissionCommandAction | undefined {
    if (command === undefined) {
      return undefined;
    }

    const first = MissionCommand.simpleCommand(command, 0);
    if (first === undefined) {
      return undefined;
    }
    if (first.operator !== '&&' || first.words[0] !== 'cd') {
      return MissionCommand.invocation(first, context.cwd);
    }

    const directory = MissionCommand.cdTarget(first.words, context);
    const second = MissionCommand.simpleCommand(command, first.end);

    return directory === undefined || second === undefined
      ? undefined
      : MissionCommand.invocation(second, directory);
  }

  private static invocation(
    command: SimpleCommand,
    directory: string,
  ): MissionCommandAction | undefined {
    if (unreadableTerminators.has(command.operator)) {
      return undefined;
    }

    return MissionCommand.actionOf(
      MissionCommand.afterLauncher(command.words),
      directory,
    );
  }

  /**
   * Reads one simple command from `start`, honouring quotes: an operator character inside single
   * or double quotes is part of a word. `undefined` when it holds a subshell, substitution,
   * backslash or unterminated quote, which this reader does not evaluate.
   */
  private static simpleCommand(
    source: string,
    start: number,
  ): SimpleCommand | undefined {
    const words: string[] = [];
    let word: string | undefined;
    let index = start;

    const finish = (operator: string, end: number): SimpleCommand => {
      if (word !== undefined) {
        words.push(word);
      }

      return { words, operator, end };
    };

    while (index < source.length) {
      const char = source.charAt(index);
      const next = source.charAt(index + 1);

      if (char === ' ' || char === '\t') {
        if (word !== undefined) {
          words.push(word);
          word = undefined;
        }
        index += 1;
      } else if (char === '\n' || char === '\r') {
        return finish('\n', index + 1);
      } else if (char === "'" || char === '"') {
        const closing = MissionCommand.closingQuote(source, index);
        if (closing === undefined) {
          return undefined;
        }
        word = (word ?? '') + source.slice(index + 1, closing);
        index = closing + 1;
      } else if (
        char === '\\' ||
        char === '`' ||
        char === '(' ||
        char === ')' ||
        (char === '$' && next === '(')
      ) {
        return undefined;
      } else if (char === '#' && word === undefined) {
        return finish('#', source.length);
      } else if (operatorCharacters.includes(char)) {
        if (word !== undefined && /^\d+$/.test(word) && '<>'.includes(char)) {
          word = undefined;
        }
        const pair = char + next;
        const operator = ['&&', '||', '<<'].includes(pair) ? pair : char;

        return finish(operator, index + operator.length);
      } else {
        word = (word ?? '') + char;
        index += 1;
      }
    }

    return finish('', index);
  }

  /** The index of the quote closing the one at `open`; `undefined` if unterminated or substituting. */
  private static closingQuote(
    source: string,
    open: number,
  ): number | undefined {
    const quote = source.charAt(open);
    let index = open + 1;
    while (index < source.length) {
      const char = source.charAt(index);
      if (char === quote) {
        return index;
      }
      if (quote === '"') {
        const substitutes =
          char === '`' || (char === '$' && source.charAt(index + 1) === '(');
        if (substitutes) {
          return undefined;
        }
        if (char === '\\') {
          index += 1;
        }
      }
      index += 1;
    }

    return undefined;
  }

  /**
   * The directory a lone `cd <dir>` moves to, or `undefined` when the words are not that. A bare
   * `cd`, `cd -`, and targets the shell expands at run time fall back to the starting `cwd`.
   */
  private static cdTarget(
    words: string[],
    context: MissionCommandContext,
  ): string | undefined {
    const [verb, ...rest] = words;
    const operands = rest[0] === '--' ? rest.slice(1) : rest;
    if (verb !== 'cd' || operands.length > 1) {
      return undefined;
    }

    const [target] = operands;
    if (
      target === undefined ||
      target === '-' ||
      /[$*?[{]|^~[^/]/.test(target)
    ) {
      return context.cwd;
    }
    if (target === '~' || target.startsWith('~/')) {
      return posix.resolve(context.home, target.slice(2));
    }

    return posix.resolve(context.cwd, target);
  }

  /** The words after the flight-rules executable, or `undefined` when the stage does not run it. */
  private static afterLauncher(stage: string[]): string[] | undefined {
    const firstCommand = stage.findIndex(
      (word) => !environmentAssignmentPattern.test(word),
    );
    if (firstCommand === -1) {
      return undefined;
    }

    const [first, ...rest] = stage.slice(firstCommand);
    if (first === 'flight-rules' || first?.endsWith('/flight-rules')) {
      return rest;
    }
    if (first === 'npx') {
      return MissionCommand.afterPackage(rest);
    }
    if (first === 'pnpm' && rest[0] === 'dlx') {
      return MissionCommand.afterPackage(rest.slice(1));
    }

    return undefined;
  }

  /** The words after the flight-rules package, provided only runner flags and no other word precede it. */
  private static afterPackage(words: string[]): string[] | undefined {
    const index = words.findIndex(
      (word) => word === packageName || word.startsWith(`${packageName}@`),
    );
    const onlyFlagsBefore = words
      .slice(0, Math.max(index, 0))
      .every((word) => word.startsWith('-'));

    if (index === -1 || !onlyFlagsBefore) {
      return undefined;
    }

    return words.slice(index + 1);
  }

  private static actionOf(
    words: string[] | undefined,
    directory: string,
  ): MissionCommandAction | undefined {
    const [group, verb, kind, id] = words ?? [];
    if (group !== 'mission') {
      return undefined;
    }
    if (verb === 'stop') {
      return { verb: 'stop' };
    }

    const parsedKind = missionKindSchema.safeParse(kind);
    const parsedId = missionIdSchema.safeParse(id);
    if (verb === 'start' && parsedKind.success && parsedId.success) {
      return {
        verb: 'start',
        kind: parsedKind.data,
        id: parsedId.data,
        directory,
      };
    }

    return undefined;
  }
}
