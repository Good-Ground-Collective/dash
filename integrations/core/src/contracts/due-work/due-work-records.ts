import { z } from 'zod';

export const dueWorkItemSchema = z.object({
  key: z
    .string()
    .min(1)
    .describe('What the provider calls the item, such as `DL-10`.'),
  title: z.string().min(1),
  url: z.url().describe('Where the work happens, in the provider.'),
  dueDate: z.iso
    .date()
    .describe('The calendar day the item is due, with no time zone.'),
});

export const dueWorkSchema = z.object({
  items: z
    .array(dueWorkItemSchema)
    .describe('Earliest due first, at most the cap the reader applies.'),
  truncated: z
    .boolean()
    .describe(
      'True when more items matched than `items` holds. Those left out are due no earlier than the last one listed.',
    ),
});

export type DueWorkItem = z.infer<typeof dueWorkItemSchema>;
export type DueWork = z.infer<typeof dueWorkSchema>;
