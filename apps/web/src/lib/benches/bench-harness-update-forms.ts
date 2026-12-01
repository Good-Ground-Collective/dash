import { z } from 'zod';

const formSchema = z.object({
  benchId: z.string().min(1),
  harnessId: z
    .string()
    .max(64)
    .regex(/^[a-z][a-z0-9]*([.-][a-z0-9]+)*$/u),
});

/** An update of one harness on one bench, as the browser posts it. It names the harness by id and carries nothing Dash would pass on as a command. */
export type BenchHarnessUpdateForm = z.infer<typeof formSchema>;

/** The form Settings → Benches posts to update a harness. A form that isn't one parses to `null`. */
export class BenchHarnessUpdateForms {
  static update(data: FormData): BenchHarnessUpdateForm | null {
    const parsed = formSchema.safeParse({
      benchId: data.get('benchId'),
      harnessId: data.get('harnessId'),
    });
    return parsed.success ? parsed.data : null;
  }
}
