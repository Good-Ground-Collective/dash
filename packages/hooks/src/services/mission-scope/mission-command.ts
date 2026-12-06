import { posix } from 'node:path';

import { z } from 'zod';

import { HeredocBodies } from '#src/services/mission-scope/heredoc-bodies.js';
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
const tokenPattern = /'[^']*'|"(?:[^"\\]|\\.)*"|&&|\|\||[;|\n]|[^\s;|&'"]+/g;
const separatorPattern = /^(?:&&|\|\||[;|\n])$/;
const environmentAssignmentPattern = /^[A-Za-z_]\w*=/;
const missionIdSchema = z.string().regex(/^[\w./#:-]+$/);

/** Recognises `flight-rules mission start|stop` inside the shell command a session ran. */
export class MissionCommand {
  /**
   * The mission action the command carries, or `undefined` when none of its stages is one. When
   * several stages are, the last in execution order wins. A start carries the directory it runs in:
   * the context's `cwd` moved by each `cd` stage before it. Heredoc bodies are text, not stages.
   */
  static parse(
    command: string | undefined,
    context: MissionCommandContext,
  ): MissionCommandAction | undefined {
    let directory = context.cwd;
    let last: MissionCommandAction | undefined;

    for (const stage of MissionCommand.stages(
      HeredocBodies.strip(command ?? ''),
    )) {
      const action = MissionCommand.actionOf(
        MissionCommand.afterLauncher(stage),
        directory,
      );
      last = action ?? last;
      directory = MissionCommand.afterCd(stage, directory, context);
    }

    return last;
  }

  /**
   * The directory after a stage: a `cd` to a literal path moves it, anything else leaves it. A
   * bare `cd`, `cd -`, and targets the shell expands at run time fall back to the starting `cwd`.
   */
  private static afterCd(
    stage: string[],
    directory: string,
    context: MissionCommandContext,
  ): string {
    if (stage[0] !== 'cd') {
      return directory;
    }

    const target = stage.slice(1).find((word) => word !== '--');
    if (
      target === undefined ||
      target === '-' ||
      /[$`*?[{]|^~[^/]/.test(target)
    ) {
      return context.cwd;
    }
    if (target === '~' || target.startsWith('~/')) {
      return posix.resolve(context.home, target.slice(2));
    }

    return posix.resolve(directory, target);
  }

  /** The command's words, grouped by the `&&`, `||`, `;`, `|` and newline separators outside quotes. */
  private static stages(command: string): string[][] {
    const stages: string[][] = [[]];

    for (const [token] of command.matchAll(tokenPattern)) {
      if (separatorPattern.test(token)) {
        stages.push([]);
      } else {
        stages.at(-1)?.push(MissionCommand.unquoted(token));
      }
    }

    return stages;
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
