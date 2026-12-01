import { z } from 'zod';

const day = 24 * 60 * 60 * 1000;

const timeFormat = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
});
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
});

const axisPropsSchema = z.object({
  from: z.number().describe('The start of the range, in milliseconds.'),
  to: z.number().describe('The end of the range, in milliseconds.'),
});

/** The times a chart is labelled with along its bottom edge: where the range starts, its middle and where it ends. A range of two days or less is labelled by the time of day, a longer one by the date. */
export class ChartTimeAxis {
  private readonly from: number;
  private readonly to: number;

  constructor(props: z.input<typeof axisPropsSchema>) {
    const valid = axisPropsSchema.parse(props);
    this.from = valid.from;
    this.to = valid.to;
  }

  get labels(): string[] {
    const format = this.to - this.from > 2 * day ? dateFormat : timeFormat;
    const middle = this.from + (this.to - this.from) / 2;
    return [this.from, middle, this.to].map((at) => format.format(at));
  }
}
