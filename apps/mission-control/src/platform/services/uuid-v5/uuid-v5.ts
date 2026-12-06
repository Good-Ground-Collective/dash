import { createHash } from 'node:crypto';

const dashes = /-/g;

/** Name-based UUIDs (RFC 4122 version 5): the same namespace and name always give the same id, so a message rebuilt after a retry keeps its id. */
export class UuidV5 {
  static of(props: { namespace: string; name: string }): string {
    const namespaceBytes = Buffer.from(
      props.namespace.replace(dashes, ''),
      'hex',
    );
    const digest = createHash('sha1')
      .update(namespaceBytes)
      .update(props.name, 'utf8')
      .digest();
    const bytes = digest.subarray(0, 16);
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

    const hex = bytes.toString('hex');
    return [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20, 32),
    ].join('-');
  }
}
