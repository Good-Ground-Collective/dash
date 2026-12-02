import type { ObjectiveProgress } from '#lib/api/objectives-contracts.ts';

/** What the ring counts: an objective's epics, or an epic's tickets. */
export type RingUnit = 'tickets' | 'epics';

/** One coloured stretch of the ring, as a share of the whole circle. */
export interface RingArc {
  stage: 'done' | 'review';
  share: number;
}

/** One line of the legend: a swatch, a bold figure and what it counts. */
export interface RingLegendLine {
  kind: 'done' | 'review' | 'open';
  figure: string;
  label: string;
}

/** How a row's progress reads as a ring: a solid check when complete, an empty track with no items, otherwise coloured arcs over a track that stands for open. */
export interface ProgressRingView {
  state: 'empty' | 'partial' | 'complete';
  /** Done first, then review, clockwise from 12 o'clock. */
  arcs: RingArc[];
  /** “All tickets closed” on a complete ring and “No progress yet” on an empty one. */
  headline: string | null;
  lines: RingLegendLine[];
  /** The ring button's accessible name: “15 done, 5 open”. */
  label: string;
}

type TrackerProgress = Extract<ObjectiveProgress, { source: 'tracker' }>;

export class ProgressRings {
  static of(props: {
    progress: ObjectiveProgress;
    unit: RingUnit;
  }): ProgressRingView {
    const { progress, unit } = props;
    if (progress.source === 'manual') {
      return ProgressRings.handSet({ percent: progress.percent, unit });
    }
    if (progress.source === 'tracker') {
      return ProgressRings.counted({ progress, unit });
    }
    return ProgressRings.empty();
  }

  private static empty(): ProgressRingView {
    return {
      state: 'empty',
      arcs: [],
      headline: 'No progress yet',
      lines: [],
      label: 'No progress yet',
    };
  }

  private static handSet(props: {
    percent: number;
    unit: RingUnit;
  }): ProgressRingView {
    if (props.percent <= 0) return ProgressRings.empty();

    const percent = Math.min(props.percent, 100);
    const figure = `${String(percent)}%`;
    if (percent === 100) {
      const headline = ProgressRings.closedHeadline(props.unit);
      return {
        state: 'complete',
        arcs: [{ stage: 'done', share: 1 }],
        headline,
        lines: [{ kind: 'done', figure, label: 'set in Dash' }],
        label: `${headline}, ${figure} done, set in Dash`,
      };
    }
    return {
      state: 'partial',
      arcs: [{ stage: 'done', share: percent / 100 }],
      headline: null,
      lines: [{ kind: 'done', figure, label: 'done, set in Dash' }],
      label: `${figure} done, set in Dash`,
    };
  }

  private static counted(props: {
    progress: TrackerProgress;
    unit: RingUnit;
  }): ProgressRingView {
    const { done, review, total } = props.progress;
    if (total <= 0) return ProgressRings.empty();

    const open = Math.max(total - done - review, 0);
    const lines: RingLegendLine[] = (
      [
        { kind: 'done', count: done, label: 'done' },
        { kind: 'review', count: review, label: 'in review' },
        { kind: 'open', count: open, label: 'open' },
      ] as const
    )
      .filter(({ count }) => count > 0)
      .map(({ kind, count, label }) => ({
        kind,
        figure: String(count),
        label,
      }));
    const counts = lines.map(({ figure, label }) => `${figure} ${label}`);
    const arcs: RingArc[] = (
      [
        { stage: 'done', share: done / total },
        { stage: 'review', share: review / total },
      ] as const
    ).filter(({ share }) => share > 0);

    if (open === 0 && review === 0) {
      const headline = ProgressRings.closedHeadline(props.unit);
      return {
        state: 'complete',
        arcs,
        headline,
        lines,
        label: [headline, ...counts].join(', '),
      };
    }
    return {
      state: 'partial',
      arcs,
      headline: null,
      lines,
      label: counts.join(', '),
    };
  }

  private static closedHeadline(unit: RingUnit): string {
    return `All ${unit} closed`;
  }
}
