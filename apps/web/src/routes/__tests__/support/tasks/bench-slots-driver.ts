import type { Locator, Page } from '@playwright/test';
import { z } from 'zod';

const savedSchema = z.object({
  benches: z.array(z.object({ benchId: z.string(), maxSlots: z.number() })),
});

export const benchSlotsDriverPropsSchema = z.object({
  page: z.custom<Page>((value) => value instanceof Object && 'goto' in value),
  missionControl: z.url().describe('The stub the settings are served by.'),
  benchName: z.string().describe('The bench as its row names it.'),
  benchId: z.uuid().describe('The same bench as Mission Control knows it.'),
});

export type BenchSlotsDriverProps = z.input<typeof benchSlotsDriverPropsSchema>;

/** One bench's Slots row on Settings → Tasks as the person sees it, and what was saved for it. */
export class BenchSlotsDriver {
  private readonly page: Page;
  private readonly missionControl: string;
  private readonly benchName: string;
  private readonly benchId: string;

  constructor(props: BenchSlotsDriverProps) {
    const valid = benchSlotsDriverPropsSchema.parse(props);
    this.page = valid.page;
    this.missionControl = valid.missionControl;
    this.benchName = valid.benchName;
    this.benchId = valid.benchId;
  }

  field(): Locator {
    return this.group().getByLabel('Slots');
  }

  pill(): Locator {
    return this.group().getByText(/in use$/u);
  }

  async saved(): Promise<number | undefined> {
    const response = await this.page.request.get(
      `${this.missionControl}/api/tasks/settings`,
    );
    return savedSchema
      .parse(await response.json())
      .benches.find((one) => one.benchId === this.benchId)?.maxSlots;
  }

  /** Whether the pill sits to the left of the field, on the same row. */
  async pillLeadsField(): Promise<boolean> {
    const pill = await this.pill().boundingBox();
    const field = await this.field().boundingBox();
    if (pill === null || field === null) return false;
    const middle = pill.y + pill.height / 2;
    return (
      pill.x + pill.width <= field.x &&
      middle > field.y &&
      middle < field.y + field.height
    );
  }

  sidewaysOverflow(): Promise<number> {
    return this.page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }

  private group(): Locator {
    return this.page.getByRole('group', { name: `${this.benchName} limits` });
  }
}
