import type { TextTruncator } from '#src/run/services/text-truncator/text-truncator.ts';

export class Utf8TextTruncator implements TextTruncator {
  truncate(text: string, limitBytes: number): string {
    const bytes = Buffer.from(text, 'utf8');
    if (bytes.length <= limitBytes) {
      return text;
    }
    let end = limitBytes;
    while (end > 0 && ((bytes[end] ?? 0) & 0xc0) === 0x80) {
      end -= 1;
    }
    return bytes.subarray(0, end).toString('utf8');
  }
}
