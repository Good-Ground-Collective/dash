import { readFile } from 'node:fs/promises';

import { artifactStatus } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';
import type {
  DecidedVerdict,
  VerdictTarget,
} from '#src/services/verdict-waiter/verdict-outcome.js';

const refusalRecordSchema = jsonLineSchema.pipe(
  z.object({
    artifactId: z.string(),
    version: z.number(),
    reason: z.string(),
    issues: z.array(z.object({ path: z.string(), message: z.string() })),
  }),
);

const statusSchema = jsonLineSchema.pipe(artifactStatus.schema);

type Reading = { file: string; text: string | undefined; present: boolean };

/**
 * Looks once for what Dash decided about one version of an artifact. A verdict counts only when
 * it names this session, this artifact and this version, and an accepted one carries no problems,
 * so a file left by another version, or one that can't be read as a verdict, is never taken for
 * one. The inbox verdict is preferred to the refusal record when both exist. The files it
 * reports as unusable are the ones that exist for this version when no verdict was found.
 */
export class VerdictReader {
  static async look(
    target: VerdictTarget,
  ): Promise<{ decided: DecidedVerdict | undefined; unusableFiles: string[] }> {
    const { mailbox, artifactId, version } = target;
    const status = await VerdictReader.read(
      mailbox.statusFile(artifactId, version),
    );
    const refusal = await VerdictReader.read(
      mailbox.refusedArtifactFile(artifactId, version),
    );
    const fromStatus = VerdictReader.fromStatus(target, status);
    const fromRefusal = VerdictReader.fromRefusal(target, refusal);
    const decided = fromStatus ?? fromRefusal;

    return {
      decided,
      unusableFiles:
        decided === undefined
          ? [status, refusal]
              .filter(({ present }) => present)
              .map(({ file }) => file)
          : [],
    };
  }

  private static fromStatus(
    target: VerdictTarget,
    reading: Reading,
  ): DecidedVerdict | undefined {
    const parsed = statusSchema.safeParse(reading.text);
    if (!parsed.success) {
      return undefined;
    }

    const verdict = parsed.data.payload;
    const forThisVersion =
      verdict.sessionId === target.sessionId &&
      verdict.artifactId === target.artifactId &&
      verdict.artifactVersion === target.version;
    const consistent =
      verdict.state === 'rejected' || verdict.problems.length === 0;
    if (!forThisVersion || !consistent) {
      return undefined;
    }

    return { status: verdict.state, file: reading.file, verdict };
  }

  private static fromRefusal(
    target: VerdictTarget,
    reading: Reading,
  ): DecidedVerdict | undefined {
    const parsed = refusalRecordSchema.safeParse(reading.text);
    if (
      !parsed.success ||
      parsed.data.artifactId !== target.artifactId ||
      parsed.data.version !== target.version
    ) {
      return undefined;
    }

    return {
      status: 'refused',
      file: reading.file,
      reason: parsed.data.reason,
      issues: parsed.data.issues,
    };
  }

  private static async read(file: string): Promise<Reading> {
    try {
      return { file, text: await readFile(file, 'utf8'), present: true };
    } catch (cause) {
      const missing =
        cause instanceof Error && 'code' in cause && cause.code === 'ENOENT';

      return { file, text: undefined, present: !missing };
    }
  }
}
