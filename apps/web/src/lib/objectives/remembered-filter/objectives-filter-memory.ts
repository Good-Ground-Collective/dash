import { z } from 'zod';
import { rememberedFilterField } from '#lib/objectives/remembered-filter/remembered-filter-field.ts';

export const objectivesFilterMemoryPropsSchema = z.object({
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
});

export type ObjectivesFilterMemoryProps = z.input<
  typeof objectivesFilterMemoryPropsSchema
>;

/** Tells the page's `?/filter` action which filter the URL now shows, so a bare `/objectives` opens on it next time. It reads only the URL, so it holds whatever control changed the filter. */
export interface ObjectivesFilterMemory {
  readonly remember: (props: { search: string }) => Promise<void>;
}

export class FetchObjectivesFilterMemory implements ObjectivesFilterMemory {
  private readonly fetcher: typeof fetch;

  constructor(props: ObjectivesFilterMemoryProps) {
    this.fetcher = objectivesFilterMemoryPropsSchema.parse(props).fetch;
  }

  readonly remember = async (props: { search: string }): Promise<void> => {
    const body = new FormData();
    body.set(rememberedFilterField, props.search);
    try {
      await this.fetcher('?/filter', {
        method: 'POST',
        body,
        headers: { 'x-sveltekit-action': 'true' },
      });
    } catch (error) {
      console.warn(`Dash did not save the objectives filter: ${String(error)}`);
    }
  };
}
