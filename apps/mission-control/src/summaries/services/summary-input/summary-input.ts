import { summaryLimits } from '#src/summaries/definitions/summary-limits/summary-limits.ts';

const codeBlock = /(`{3,}|~{3,})[\s\S]*?(?:\1|$)/gu;

/** What is sent to the provider of an agent's last message: its prose, with every code block taken out, cut to a fixed length. */
export class SummaryInput {
  /** The message without its fenced code blocks, an unclosed one included, tidied and cut to `maxInputCharacters`. `null` when nothing but code was left. */
  static of(message: string): string | null {
    const prose = message
      .replaceAll(codeBlock, '\n')
      .replaceAll(/\n{3,}/gu, '\n\n')
      .trim();
    if (prose === '') {
      return null;
    }
    return Array.from(prose)
      .slice(0, summaryLimits.maxInputCharacters)
      .join('');
  }
}
