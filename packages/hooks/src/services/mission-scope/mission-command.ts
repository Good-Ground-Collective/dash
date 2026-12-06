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

const packageName = '@good-ground-collective/flight-rules';
const wordPattern = /'[^']*'|"(?:[^"\\]|\\.)*"|[^\s'"]+/g;
const unsafeCharacterPattern = /[\n\r;|<>()`#]/;
const environmentAssignmentPattern = /^[A-Za-z_]\w*=/;
const missionIdSchema = z.string().regex(/^[\w./:-]+$/);

/** Recognises a `flight-rules mission start|stop` that is the whole shell command a session ran. */
export class MissionCommand {
  /**
   * The mission action the command carries, or `undefined` when it is not exactly one simple
   * mission invocation, optionally after a single leading `cd <dir> &&`. Any other separator,
   * newline, comment, redirection, heredoc, subshell or substitution makes the command unreadable,
   * so it carries no action. A start carries the directory it runs in: the `cd` target, or the
   * context's `cwd` when there is no `cd`.
   */
  static parse(
    command: string | undefined,
    context: MissionCommandContext,
  ): MissionCommandAction | undefined {
    if (command === undefined || unsafeCharacterPattern.test(command)) {
      return undefined;
    }

    const parts = command.split('&&');
    if (parts.length > 2 || parts.some((part) => part.includes('&'))) {
      return undefined;
    }

    const invocation = MissionCommand.words(parts.at(-1) ?? '');
    const directory =
      parts.length === 2
        ? MissionCommand.cdTarget(MissionCommand.words(parts[0] ?? ''), context)
        : context.cwd;

    return directory === undefined
      ? undefined
      : MissionCommand.actionOf(
          MissionCommand.afterLauncher(invocation),
          directory,
        );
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

  private static words(part: string): string[] {
    return [...part.matchAll(wordPattern)].map(([word]) =>
      MissionCommand.unquoted(word),
    );
  }

  private static unquoted(token: string): string {
    const quote = token[0];
    if ((quote === "'" || quote === '"') && token.length >= 2) {
      return token.slice(1, -1);
    }

    return token;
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
