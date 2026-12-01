import { z } from 'zod';
import type {
  BenchChart,
  ChartLine,
} from '#lib/benches/charts/bench-charts.ts';

/** One line of a chart, ready to draw. */
export interface DrawnLine {
  label: string;
  tone: ChartLine['tone'];
  /** An SVG path, in the chart's `width` by `height` box. Empty when the line has no points. */
  path: string;
  /** The newest value on the line, or `null` with none. */
  latest: number | null;
}

/** A chart laid out in a box. */
export interface DrawnChart {
  /** The value at the top of the box. */
  top: number;
  lines: DrawnLine[];
}

const minimumGapMs = 15 * 60 * 1000;

const layoutPropsSchema = z.object({
  chart: z.custom<BenchChart>(),
  from: z.number(),
  to: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
});

/** Draws a chart's lines as SVG paths. Time runs left to right across the range, so a bench that went quiet leaves a break rather than a line joined across the silence. */
export class ChartPath {
  private readonly layout: z.output<typeof layoutPropsSchema>;

  constructor(props: z.input<typeof layoutPropsSchema>) {
    this.layout = layoutPropsSchema.parse(props);
  }

  get drawn(): DrawnChart {
    const { chart } = this.layout;
    const highest = Math.max(
      0,
      ...chart.lines.flatMap((line) => line.points.map(({ value }) => value)),
    );
    const top = chart.ceiling ?? (highest > 0 ? highest * 1.1 : 1);
    return {
      top,
      lines: chart.lines.map((line) => ({
        label: line.label,
        tone: line.tone,
        path: this.path({ line, top }),
        latest: line.points.at(-1)?.value ?? null,
      })),
    };
  }

  private path(props: { line: ChartLine; top: number }): string {
    const gapMs = ChartPath.gapAfter(props.line);
    const commands: string[] = [];
    let previous: number | null = null;

    for (const point of props.line.points) {
      const joined = previous !== null && point.at - previous <= gapMs;
      commands.push(
        `${joined ? 'L' : 'M'}${this.x(point.at).toFixed(1)} ${this.y({ value: point.value, top: props.top }).toFixed(1)}`,
      );
      previous = point.at;
    }
    return commands.join(' ');
  }

  private x(at: number): number {
    const { from, to, width } = this.layout;
    const share = (at - from) / (to - from);
    return Math.min(1, Math.max(0, share)) * width;
  }

  private y(props: { value: number; top: number }): number {
    const share = Math.min(1, Math.max(0, props.value / props.top));
    return this.layout.height - share * this.layout.height;
  }

  /** Three times the usual step between points, and never under fifteen minutes. */
  private static gapAfter(line: ChartLine): number {
    const steps = line.points
      .slice(1)
      .map((point, index) => point.at - (line.points[index]?.at ?? point.at))
      .toSorted((left, right) => left - right);
    const usual = steps[Math.floor(steps.length / 2)] ?? 0;
    return Math.max(minimumGapMs, usual * 3);
  }
}
