import { randomUUID } from 'node:crypto';
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';
import { UnreadableMetricsExportError } from '#src/errors.js';
import {
  type MetricsExport,
  metricsExportSchema,
} from '#src/services/metrics-export/metrics-export.js';

const directoryMetricsExportBufferPropsSchema = z.object({
  directory: z.string().min(1),
  maxBytes: z
    .int()
    .positive()
    .describe(
      'Past this many bytes in the directory, the oldest exports are dropped.',
    ),
});

export type DirectoryMetricsExportBufferProps = z.input<
  typeof directoryMetricsExportBufferPropsSchema
>;

const bufferedHeaderSchema = jsonLineSchema.pipe(
  metricsExportSchema.omit({ body: true }),
);

/** Counts exports added in this process, so ones added in the same millisecond keep their arrival order. */
let arrivals = 0;

/** An export waiting in the buffer, named so it can be removed once it has been delivered. */
export interface BufferedMetricsExport {
  id: string;
  export: MetricsExport;
}

/** Holds the exports bound for Dash until Dash has acknowledged them. */
export interface MetricsExportBuffer {
  /** Keeps the export, and returns how many older ones were dropped to stay within the size limit. */
  add(metricsExport: MetricsExport): Promise<number>;
  /** The oldest export, `undefined` when none is waiting. Throws `UnreadableMetricsExportError` after discarding one that can't be read. */
  oldest(): Promise<BufferedMetricsExport | undefined>;
  remove(id: string): Promise<void>;
  isEmpty(): Promise<boolean>;
}

/**
 * A `MetricsExportBuffer` with one owner-only file per export in a directory, so an export survives
 * the tee, Mission Control or the laptop restarting. A file is a JSON header line followed by the
 * body bytes, written under a temporary name and renamed so a reader never sees half of one.
 */
export class DirectoryMetricsExportBuffer implements MetricsExportBuffer {
  private readonly directory: string;
  private readonly maxBytes: number;

  constructor(props: DirectoryMetricsExportBufferProps) {
    const valid = directoryMetricsExportBufferPropsSchema.parse(props);

    this.directory = valid.directory;
    this.maxBytes = valid.maxBytes;
  }

  async add(metricsExport: MetricsExport): Promise<number> {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });

    arrivals += 1;
    const arrival = String(arrivals).padStart(9, '0');
    const id = `${String(Date.now()).padStart(15, '0')}-${arrival}-${randomUUID()}`;
    const header = JSON.stringify({
      contentType: metricsExport.contentType,
      contentEncoding: metricsExport.contentEncoding,
    });
    const temporaryPath = this.pathOf(`${id}.tmp`);
    await writeFile(
      temporaryPath,
      Buffer.concat([Buffer.from(`${header}\n`), metricsExport.body]),
      { mode: 0o600 },
    );
    await rename(temporaryPath, this.pathOf(`${id}.export`));

    return this.dropOldestBeyondLimit();
  }

  async oldest(): Promise<BufferedMetricsExport | undefined> {
    const [name] = await this.exportNames();
    if (name === undefined) {
      return undefined;
    }

    const exportPath = this.pathOf(name);
    const bytes = await readFile(exportPath).catch(() => undefined);
    const newline = bytes?.indexOf(0x0a) ?? -1;
    const header =
      bytes === undefined || newline < 0
        ? undefined
        : bufferedHeaderSchema.safeParse(
            bytes.subarray(0, newline).toString('utf8'),
          );
    if (bytes === undefined || header === undefined || !header.success) {
      await rm(exportPath, { force: true });
      throw new UnreadableMetricsExportError({ exportPath });
    }

    return {
      id: name,
      export: { ...header.data, body: bytes.subarray(newline + 1) },
    };
  }

  async remove(id: string): Promise<void> {
    await rm(this.pathOf(id), { force: true });
  }

  async isEmpty(): Promise<boolean> {
    return (await this.exportNames()).length === 0;
  }

  private async dropOldestBeyondLimit(): Promise<number> {
    const names = await this.exportNames();
    const sizes = await Promise.all(
      names.map(
        async (name) =>
          (await stat(this.pathOf(name)).catch(() => undefined))?.size ?? 0,
      ),
    );

    let total = sizes.reduce((sum, size) => sum + size, 0);
    let dropped = 0;
    while (total > this.maxBytes && dropped < names.length - 1) {
      await this.remove(names[dropped] ?? '');
      total -= sizes[dropped] ?? 0;
      dropped += 1;
    }
    return dropped;
  }

  /** Arrival-ordered: each name starts with the millisecond the export arrived, then its arrival count in that process. */
  private async exportNames(): Promise<string[]> {
    const names = await readdir(this.directory).catch(() => []);
    return names.filter((name) => name.endsWith('.export')).sort();
  }

  private pathOf(name: string): string {
    return path.join(this.directory, name);
  }
}
