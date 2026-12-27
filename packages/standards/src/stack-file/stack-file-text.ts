import { stackFileMaxBytes } from '#src/contracts/stack-file/stack-file-limits.js';
import { StackFileRefusal } from '#src/stack-file/stack-file-refusal.js';

/** The rules on a stack file's characters, checked before any parser sees it. The two YAML parsers break lines and space tokens differently on the characters refused here. */
export class StackFileText {
  private static readonly REFUSED =
    /[^\n\r\P{Cc}]|\r(?!\n)|[\u2028\u2029\uFEFF\uFFFE\uFFFF]|\p{Surrogate}/u;

  private static readonly DOCUMENT_ENDS =
    /^\.\.\.(?:[ \r]|$)[\s\S]*^\.\.\.(?:[ \r]|$)/m;

  private static readonly COMPLEX_KEY = /(?:^|[[{,]) *(?:- +)*\?(?:[ \r]|$)/m;

  /** The text to parse. It ends with a line break, which decides what a block value at the end of a file holds in one parser only. */
  static of(source: string | Uint8Array): string {
    const bytes =
      source instanceof Uint8Array ? source : new TextEncoder().encode(source);

    if (bytes.byteLength > stackFileMaxBytes) {
      throw new StackFileRefusal({
        message: `The file is over ${stackFileMaxBytes} bytes.`,
      });
    }
    const text =
      source instanceof Uint8Array ? StackFileText.decoded(source) : source;

    if (StackFileText.REFUSED.test(text)) {
      throw new StackFileRefusal({
        message:
          'The file holds a tab, a byte order mark, another control character or an unusual line break.',
      });
    }
    if (/^%/m.test(text)) {
      throw new StackFileRefusal({
        message: 'YAML directives are not allowed.',
      });
    }
    if (StackFileText.COMPLEX_KEY.test(text)) {
      throw new StackFileRefusal({
        message: '`?` mapping keys are not allowed.',
      });
    }

    if (StackFileText.DOCUMENT_ENDS.test(text)) {
      throw new StackFileRefusal({
        message: 'The file must hold one YAML document.',
      });
    }

    return text.endsWith('\n') ? text : `${text}\n`;
  }

  private static decoded(bytes: Uint8Array): string {
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
        bytes,
      );
    } catch {
      throw new StackFileRefusal({ message: 'The file is not valid UTF-8.' });
    }
  }
}
