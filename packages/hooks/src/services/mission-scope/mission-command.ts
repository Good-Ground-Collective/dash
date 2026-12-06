import { z } from 'zod';

import {
  type MissionKind,
  missionKindSchema,
} from '#src/services/mission-scope/mission-scope-record.js';

/** What a session's shell command did to its mission: began one over an epic or initiative, or ended it. */
export type MissionCommandAction =
  { verb: 'start'; kind: MissionKind; id: string } | { verb: 'stop' };

const packageName = '@good-ground-collective/flight-rules';
const tokenPattern = /'[^']*'|"(?:[^"\\]|\\.)*"|&&|\|\||[;|\n]|[^\s;|&'"]+/g;
const separatorPattern = /^(?:&&|\|\||[;|\n])$/;
const environmentAssignmentPattern = /^[A-Za-z_]\w*=/;
const missionIdSchema = z.string().regex(/^[\w./#:-]+$/);

/** Recognises `flight-rules mission start|stop` inside the shell command a session ran. */
export class MissionCommand {
  /** The mission action the command carries, or `undefined` when none of its stages is one. */
  static parse(command: string | undefined): MissionCommandAction | undefined {
    for (const stage of MissionCommand.stages(command ?? '')) {
      const action = MissionCommand.actionOf(
        MissionCommand.afterLauncher(stage),
      );
      if (action !== undefined) {
        return action;
      }
    }

    return undefined;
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
      return { verb: 'start', kind: parsedKind.data, id: parsedId.data };
    }

    return undefined;
  }
}
