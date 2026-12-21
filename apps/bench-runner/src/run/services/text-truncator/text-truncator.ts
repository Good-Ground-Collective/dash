export interface TextTruncator {
  /** The longest start of `text` that fits `limitBytes` once encoded as UTF-8, never cutting a character. */
  truncate(text: string, limitBytes: number): string;
}
