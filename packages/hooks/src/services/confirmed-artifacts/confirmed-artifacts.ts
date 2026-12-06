import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';

const confirmedArtifactsPropsSchema = z.object({
  filePath: z.string().startsWith('/'),
});

export type ConfirmedArtifactsProps = z.input<
  typeof confirmedArtifactsPropsSchema
>;

const confirmedArtifactsFileSchema = jsonLineSchema.pipe(
  z.object({
    confirmedAtMs: z
      .record(z.string().regex(/^[0-9a-f]{64}$/), z.number())
      .describe(
        'Each hash Mission Control held, and when the relay learned it.',
      ),
  }),
);

const lifetimeMs = 30 * 24 * 60 * 60 * 1000;

/** The artifact content hashes Mission Control is known to hold, so the relay spends no `HEAD` on them. */
export interface ConfirmedArtifacts {
  /** Replaces what is held with what was last saved; a missing or damaged file means none are known. */
  load(): Promise<void>;
  has(sha256: string): boolean;
  add(sha256: string): void;
  /** Forgets hashes, because Mission Control turned out not to hold them, so the next delivery checks again. */
  forget(sha256s: readonly string[]): void;
  /** Writes the set if it changed since it was loaded or last saved. */
  save(): Promise<void>;
}

/**
 * Confirmed hashes kept in one JSON file, `{"confirmedAtMs": {"<sha256>": <epoch ms>}}`, replaced
 * atomically so a killed relay leaves it whole. A hash confirmed more than 30 days ago counts as
 * unknown and is dropped on the next save, so a Mission Control that lets old content go is asked again.
 */
export class FileConfirmedArtifacts implements ConfirmedArtifacts {
  private readonly filePath: string;
  private readonly confirmed = new Map<string, number>();
  private unsaved = false;

  constructor(props: ConfirmedArtifactsProps) {
    this.filePath = confirmedArtifactsPropsSchema.parse(props).filePath;
  }

  async load(): Promise<void> {
    const text = await readFile(this.filePath, 'utf8').catch(() => undefined);
    const parsed = confirmedArtifactsFileSchema.safeParse(text);

    this.confirmed.clear();
    for (const [sha256, at] of Object.entries(
      parsed.success ? parsed.data.confirmedAtMs : {},
    )) {
      this.confirmed.set(sha256, at);
    }
    this.unsaved = false;
  }

  has(sha256: string): boolean {
    const at = this.confirmed.get(sha256);
    return at !== undefined && Date.now() - at < lifetimeMs;
  }

  add(sha256: string): void {
    this.confirmed.set(sha256, Date.now());
    this.unsaved = true;
  }

  forget(sha256s: readonly string[]): void {
    for (const sha256 of sha256s) {
      this.unsaved = this.confirmed.delete(sha256) || this.unsaved;
    }
  }

  async save(): Promise<void> {
    if (!this.unsaved) {
      return;
    }
    for (const [sha256, at] of this.confirmed) {
      if (Date.now() - at >= lifetimeMs) {
        this.confirmed.delete(sha256);
      }
    }

    const temporary = `${this.filePath}.${process.pid}.tmp`;
    await mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      await writeFile(
        temporary,
        JSON.stringify({ confirmedAtMs: Object.fromEntries(this.confirmed) }),
        { mode: 0o600 },
      );
      await rename(temporary, this.filePath);
    } catch (cause) {
      await rm(temporary, { force: true });
      throw cause;
    }
    this.unsaved = false;
  }
}
