import { posix } from 'node:path';

import { z } from 'zod';

import {
  type SimpleCommand,
  ShellLineReader,
} from '#src/services/mission-scope/shell-line-reader.js';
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

const packageName = '@good-ground-collective/flight-rules';
const environmentAssignmentPattern = /^[A-Za-z_]\w*=/;
const missionIdSchema = z.string().regex(/^[\w./:-]+$/);
const refusedTerminators = new Set(['<<', '\n', '||', '&']);
const listContinuers = new Set(['&&', '|']);
const listBreakers = new Set(['||', '&']);
const commandWrappers = new Set([
  'command',
  'builtin',
  'exec',
  'env',
  'nohup',
  'eval',
]);
const reservedWords = new Set([
  '{',
  '}',
  '!',
  'if',
  'then',
  'else',
  'elif',
  'fi',
  'case',
  'esac',
  'for',
  'select',
  'while',
  'until',
  'do',
  'done',
  'function',
  '[[',
  ']]',
  'time',
  'coproc',
]);

/** Recognises a `flight-rules mission start|stop` that is the first command of a shell line. */
export class MissionCommand {
  /**
   * The mission action the command carries, or `undefined` when the line does not begin with a
   * mission invocation, optionally after a single leading `cd <dir> &&`. What follows the
   * invocation is allowed: redirections, a pipe, `;`, `&&`, further commands and a trailing
   * comment. `||` or a control `&` anywhere in the and-or list holding the invocation, up to the
   * first `;` or newline, is refused, since the line's outcome or backgrounding then no longer
   * reflects the start; so is a newline or comment right after `&&` or `|`, which continues that
   * list. Also refused is a later command on the line that is itself a mission start or stop,
   * that begins with a reserved word or grouping token (`{`, `if`, `!` and the like) or a wrapper
   * (`command`, `builtin`, `exec`, `env`, `nohup`, `eval`), or a rest of the line that cannot be
   * read. Later lists may use `||` and `&` freely. Anything before the invocation makes the line
   * unreadable, as do a subshell, substitution, backslash, heredoc or newline met while reading
   * it. A start carries the directory it runs in: the `cd` target, or the context's `cwd` when
   * there is no `cd`.
   */
  static parse(
    command: string | undefined,
    context: MissionCommandContext,
  ): MissionCommandAction | undefined {
    if (command === undefined) {
      return undefined;
    }

    const first = ShellLineReader.simpleCommand(command, 0);
    if (first === undefined) {
      return undefined;
    }
    if (first.operator !== '&&' || first.words[0] !== 'cd') {
      return MissionCommand.invocation(command, first, context.cwd);
    }

    const directory = MissionCommand.cdTarget(first.words, context);
    const second = ShellLineReader.simpleCommand(command, first.end);

    return directory === undefined || second === undefined
      ? undefined
      : MissionCommand.invocation(command, second, directory);
  }

  private static invocation(
    source: string,
    command: SimpleCommand,
    directory: string,
  ): MissionCommandAction | undefined {
    if (refusedTerminators.has(command.operator)) {
      return undefined;
    }

    const action = MissionCommand.actionOf(
      MissionCommand.afterLauncher(command.words),
      directory,
    );

    return action !== undefined &&
      MissionCommand.restIsClear(
        source,
        command.end,
        listContinuers.has(command.operator),
      )
      ? action
      : undefined;
  }

  /**
   * Whether every later simple command from `start` can be read and none is itself a mission start
   * or stop, which would make the line's outcome ambiguous. While `inList` the commands still
   * belong to the invocation's and-or list, where `||` and a control `&` are refused too.
   */
  private static restIsClear(
    source: string,
    start: number,
    inList: boolean,
  ): boolean {
    let index = start;
    let sameList = inList;
    while (index < source.length) {
      const next = ShellLineReader.simpleCommand(source, index);
      if (
        next === undefined ||
        next.operator === '<<' ||
        (sameList && MissionCommand.endsOrContinues(next)) ||
        MissionCommand.isMissionVerb(next.words) ||
        MissionCommand.startsCompound(next.words) ||
        MissionCommand.wrapsCommand(next.words)
      ) {
        return false;
      }
      sameList = sameList && listContinuers.has(next.operator);
      index = next.end;
    }

    return true;
  }

  /**
   * Whether a command still in the invocation's list is ended by `||` or a control `&`, or is an
   * empty command ended by a newline or comment: a continuation line this scan does not follow.
   */
  private static endsOrContinues(command: SimpleCommand): boolean {
    const continuation =
      command.words.length === 0 &&
      (command.operator === '\n' || command.operator === '#');

    return continuation || listBreakers.has(command.operator);
  }

  private static commandWord(words: string[]): string | undefined {
    return words.find((word) => !environmentAssignmentPattern.test(word));
  }

  private static startsCompound(words: string[]): boolean {
    const first = MissionCommand.commandWord(words);

    return first !== undefined && reservedWords.has(first);
  }

  private static wrapsCommand(words: string[]): boolean {
    const first = MissionCommand.commandWord(words);

    return first !== undefined && commandWrappers.has(posix.basename(first));
  }

  private static isMissionVerb(words: string[]): boolean {
    const [group, verb] = MissionCommand.afterLauncher(words) ?? [];

    return group === 'mission' && (verb === 'start' || verb === 'stop');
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
    const firstCommand = MissionCommand.commandWord(stage);
    if (firstCommand === undefined) {
      return undefined;
    }

    const [first, ...rest] = stage.slice(stage.indexOf(firstCommand));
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
