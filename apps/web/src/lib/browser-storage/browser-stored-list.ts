import { z } from 'zod';

export const browserStoredListPropsSchema = z.object({
  key: z.string().min(1),
  item: z.custom<z.ZodType>((value) => value instanceof z.ZodType),
});

const storedListSchema = <Item extends z.ZodType>(item: Item) =>
  z
    .string()
    .transform((raw, context): z.input<z.ZodArray<Item>> => {
      try {
        return JSON.parse(raw);
      } catch {
        context.addIssue({ code: 'custom', message: 'Not valid JSON' });
        return z.NEVER;
      }
    })
    .pipe(z.array(item));

/**
 * A list of values kept under one localStorage key in this browser. Storage can be missing,
 * full or blocked, so a failed or invalid read is an empty list and a failed write is dropped.
 */
export class BrowserStoredList<Item extends z.ZodType = z.ZodType> {
  private readonly key: string;
  private readonly item: Item;

  constructor(props: { key: string; item: Item }) {
    const valid = browserStoredListPropsSchema.parse(props);
    this.key = valid.key;
    this.item = props.item;
  }

  read(): z.output<Item>[] {
    try {
      const raw = localStorage.getItem(this.key);
      if (raw === null) return [];
      const parsed = storedListSchema(this.item).safeParse(raw);
      return parsed.success ? parsed.data : [];
    } catch {
      return [];
    }
  }

  write(values: z.output<Item>[]): void {
    try {
      localStorage.setItem(this.key, JSON.stringify(values));
    } catch {
      return;
    }
  }
}
