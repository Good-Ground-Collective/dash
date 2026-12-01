import type {
  BriefingLinkedText,
  BriefingParagraph,
} from '#src/briefing/contracts/briefing-written.ts';
import { BriefingSentences } from '#src/briefing/services/briefing-sentences/briefing-sentences.ts';

const nonWordCharacters = /[^\p{L}\p{N}]+/gu;

/** Takes out a sentence the briefing has already said, reading the opening, then the actions, then the closing. Two sentences are the same when their words match and they cite the same items, so two actions that both say "Review it." about different pull requests stay. An action left with nothing is dropped. */
export class BriefingRepeatTrim {
  static of(text: BriefingLinkedText): BriefingLinkedText {
    const said = new Set<string>();
    const withoutRepeats = (
      paragraph: BriefingParagraph,
    ): BriefingParagraph => ({
      segments: BriefingSentences.filter({
        segments: paragraph.segments,
        keep: (sentence) => BriefingRepeatTrim.isNew(said, sentence),
      }),
    });

    return {
      ...text,
      opening: withoutRepeats(text.opening),
      actions: text.actions
        .map(withoutRepeats)
        .filter(({ segments }) => segments.length > 0),
      closing: withoutRepeats(text.closing),
    };
  }

  private static isNew(
    said: Set<string>,
    sentence: { text: string; urls: readonly string[] },
  ): boolean {
    const words = sentence.text
      .toLowerCase()
      .replace(nonWordCharacters, ' ')
      .trim();
    if (words === '') return true;

    const key = `${words}|${sentence.urls.join(',')}`;
    if (said.has(key)) return false;
    said.add(key);
    return true;
  }
}
