import { createHash } from 'node:crypto';

import type { core } from 'zod';

/** The ETag of a polled answer, such as a bench's config or a person's I’m away, so a caller that sends it back in `If-None-Match` learns that nothing changed. */
export class EntityTag {
  /** A strong ETag from the payload alone, because every `bench.config` message carries a new id and time. */
  static of(payload: core.util.JSONType): string {
    const digest = createHash('sha256')
      .update(JSON.stringify(payload))
      .digest('hex')
      .slice(0, 32);
    return `"${digest}"`;
  }

  /** Whether an `If-None-Match` header names `tag`, in a list or as `*`, weak or strong. */
  static matches(props: { header: string | undefined; tag: string }): boolean {
    if (props.header === undefined) {
      return false;
    }
    return props.header
      .split(',')
      .map((candidate) => candidate.trim().replace(/^W\//u, ''))
      .some((candidate) => candidate === '*' || candidate === props.tag);
  }
}
