import { BriefingSegmentSpacing } from '#src/briefing/services/briefing-segment-spacing/briefing-segment-spacing.ts';

const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });

/** Counts and cuts the sentences of text that is split into segments, so a briefing part can be held to its length. Segments are spaced first, so a missing space between two sentences never merges them. */
export class BriefingSentences {
  static count(
    segments: readonly { text: string; url?: string | null }[],
  ): number {
    return BriefingSentences.sentencesOf(segments).length;
  }

  /** Whether the segments hold between `min` and `max` sentences, both included. */
  static isWithin(props: {
    segments: readonly { text: string; url?: string | null }[];
    min: number;
    max: number;
  }): boolean {
    const count = BriefingSentences.count(props.segments);
    return count >= props.min && count <= props.max;
  }

  /** The segments cut after their `limit`th sentence, or as they are when they hold no more. */
  static trim<T extends { text: string; url?: string | null }>(props: {
    segments: readonly T[];
    limit: number;
  }): T[] {
    const segments = BriefingSegmentSpacing.apply(props.segments);
    const sentences = BriefingSentences.sentencesOf(segments);
    const last = sentences[props.limit - 1];
    if (last === undefined || sentences.length <= props.limit) {
      return segments;
    }

    const end = last.start + last.text.length;
    const kept: T[] = [];
    let offset = 0;
    for (const segment of segments) {
      const room = end - offset;
      offset += segment.text.length;
      if (room <= 0) break;
      const text = segment.text.slice(0, room);
      if (text.trim() !== '') kept.push({ ...segment, text });
    }
    return kept;
  }

  /** The segments without the sentences `keep` refuses, asked in reading order. A sentence is what a reader sees, so it is cut out of whichever segments carry it, and a segment left with only whitespace is dropped. */
  static filter<T extends { text: string; url?: string | null }>(props: {
    segments: readonly T[];
    keep: (sentence: { text: string; urls: readonly string[] }) => boolean;
  }): T[] {
    const segments = BriefingSegmentSpacing.apply(props.segments);
    const joined = segments.map(({ text }) => text).join('');
    const kept = Array.from({ length: joined.length }, () => true);
    for (const { index, segment } of segmenter.segment(joined)) {
      const text = segment.trimEnd();
      if (text.trim() === '') continue;
      const urls = BriefingSentences.urlsWithin({
        segments,
        start: index,
        end: index + text.length,
      });
      if (props.keep({ text, urls })) continue;
      kept.fill(false, index, index + segment.length);
    }

    const filtered: T[] = [];
    let offset = 0;
    for (const segment of segments) {
      const text = segment.text
        .split('')
        .filter((_, position) => kept[offset + position])
        .join('');
      offset += segment.text.length;
      if (text.trim() !== '') filtered.push({ ...segment, text });
    }
    const last = filtered.at(-1);
    if (last !== undefined) last.text = last.text.trimEnd();
    return filtered;
  }

  private static urlsWithin(props: {
    segments: readonly { text: string; url?: string | null }[];
    start: number;
    end: number;
  }): string[] {
    const urls: string[] = [];
    let offset = 0;
    for (const { text, url } of props.segments) {
      const overlaps = offset < props.end && offset + text.length > props.start;
      if (overlaps && url !== undefined && url !== null) urls.push(url);
      offset += text.length;
    }
    return urls;
  }

  private static sentencesOf(
    segments: readonly { text: string; url?: string | null }[],
  ): { start: number; text: string }[] {
    const joined = BriefingSegmentSpacing.apply(segments)
      .map(({ text }) => text)
      .join('');
    return [...segmenter.segment(joined)]
      .map(({ index, segment }) => ({
        start: index,
        text: segment.trimEnd(),
      }))
      .filter(({ text }) => text.trim() !== '');
  }
}
