import { randomBytes } from 'node:crypto';

/**
 * Time-ordered envelope IDs (UUIDv7, RFC 9562). The outbox file is named `<id>.json` and both relays
 * deliver in file-name order, so an ID that sorts after another is delivered after it. A withdrawal
 * must never reach Dash before its question, or Dash rejects it as an unknown question.
 */
export class OrderedEnvelopeId {
  /** An ID stamped at `at` milliseconds since the epoch. */
  static at(at: number): string {
    const bytes = randomBytes(16);
    bytes.writeUIntBE(at, 0, 6);
    bytes[6] = (bytes[6]! & 0x0f) | 0x70;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;

    const hex = bytes.toString('hex');
    return [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
    ].join('-');
  }

  /** An ID that sorts strictly after `earlier`, even when generated in the same millisecond. */
  static after(earlier: string, now: number): string {
    return OrderedEnvelopeId.at(
      Math.max(now, OrderedEnvelopeId.timestamp(earlier) + 1),
    );
  }

  private static timestamp(id: string): number {
    return Number.parseInt(id.replaceAll('-', '').slice(0, 12), 16);
  }
}
