import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';

const publishedVersionSchema = z.object({
  version: z.int().min(1).max(999),
  envelopeId: z.uuid(),
});

export type PublishedVersion = z.infer<typeof publishedVersionSchema>;

/** The `artifacts/` folder of one session's mailbox: the content files Dash fetches by hash, and what has been published for each artifact. */
export interface ArtifactFolder {
  /** Stores `bytes` as `<sha256>`, whole or not at all. */
  writeContent(props: { sha256: string; bytes: Buffer }): Promise<void>;
  /** The last version published for the artifact, or `undefined` when this session never published it. */
  lastPublished(artifactId: string): Promise<PublishedVersion | undefined>;
  recordPublished(
    artifactId: string,
    published: PublishedVersion,
  ): Promise<void>;
}

/**
 * An `ArtifactFolder` on the local disk. Every file is built under a dot-name and renamed into
 * place with mode 0600 in a 0700 folder. The record of an artifact's last version is
 * `.<artifactId>.json`, a dot-name so nothing listing content hashes mistakes it for content.
 */
export class FileArtifactFolder implements ArtifactFolder {
  private readonly directory: string;

  constructor(props: { directory: string }) {
    this.directory = z.string().startsWith('/').parse(props.directory);
  }

  async writeContent(props: { sha256: string; bytes: Buffer }): Promise<void> {
    await this.writeAtomically(
      path.join(this.directory, props.sha256),
      props.bytes,
    );
  }

  async lastPublished(
    artifactId: string,
  ): Promise<PublishedVersion | undefined> {
    const text = await readFile(this.recordFile(artifactId), 'utf8').catch(
      () => '',
    );
    const parsed = jsonLineSchema.pipe(publishedVersionSchema).safeParse(text);

    return parsed.success ? parsed.data : undefined;
  }

  async recordPublished(
    artifactId: string,
    published: PublishedVersion,
  ): Promise<void> {
    await this.writeAtomically(
      this.recordFile(artifactId),
      JSON.stringify(published),
    );
  }

  private recordFile(artifactId: string): string {
    return path.join(this.directory, `.${z.uuid().parse(artifactId)}.json`);
  }

  private async writeAtomically(
    target: string,
    data: Buffer | string,
  ): Promise<void> {
    const temporary = path.join(
      this.directory,
      `.${path.basename(target)}.${process.pid}.tmp`,
    );

    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    try {
      await writeFile(temporary, data, { mode: 0o600 });
      await rename(temporary, target);
    } catch (cause) {
      await rm(temporary, { force: true });
      throw cause;
    }
  }
}
