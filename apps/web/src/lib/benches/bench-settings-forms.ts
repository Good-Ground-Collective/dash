import { z } from 'zod';
import type { BenchWatchEdit } from '#lib/benches/bench-watch-edits.ts';

/** The range Mission Control accepts for seconds between samples. */
export const samplingIntervalLimits = { min: 1, max: 3600 } as const;

const nameSchema = z.string().trim().min(1).max(256);

const benchFieldsSchema = { benchId: z.string().min(1) };

const formSchema = z.discriminatedUnion('intent', [
  z.object({
    ...benchFieldsSchema,
    intent: z.literal('add'),
    name: nameSchema,
  }),
  z.object({
    ...benchFieldsSchema,
    intent: z.literal('remove'),
    name: nameSchema,
  }),
  z.object({
    ...benchFieldsSchema,
    intent: z.literal('restore'),
    name: nameSchema,
  }),
  z.object({ ...benchFieldsSchema, intent: z.literal('reset') }),
  z.object({
    ...benchFieldsSchema,
    intent: z.literal('interval'),
    seconds: z
      .string()
      .trim()
      .transform((value) => (value === '' ? null : Number(value)))
      .pipe(
        z
          .int()
          .min(samplingIntervalLimits.min)
          .max(samplingIntervalLimits.max)
          .nullable(),
      ),
  }),
]);

const personalFormSchema = z.object({
  ...benchFieldsSchema,
  personal: z.enum(['true', 'false']).transform((value) => value === 'true'),
});

/** The Personal switch of one bench, as the browser posts it. */
export type BenchPersonalForm = z.infer<typeof personalFormSchema>;

/** A change to one bench, as the browser posts it. */
export interface BenchSettingsForm {
  benchId: string;
  edit: BenchWatchEdit;
}

/** The forms Settings → Benches posts. A form that isn't one of these parses to `null`. */
export class BenchSettingsForms {
  static personal(data: FormData): BenchPersonalForm | null {
    const parsed = personalFormSchema.safeParse({
      benchId: data.get('benchId'),
      personal: data.get('personal'),
    });
    return parsed.success ? parsed.data : null;
  }

  static change(data: FormData): BenchSettingsForm | null {
    const parsed = formSchema.safeParse({
      benchId: data.get('benchId'),
      intent: data.get('intent'),
      name: data.get('name') ?? undefined,
      seconds: data.get('seconds') ?? undefined,
    });
    if (!parsed.success) {
      return null;
    }

    const form = parsed.data;
    if (form.intent === 'reset') {
      return { benchId: form.benchId, edit: { kind: 'reset' } };
    }
    if (form.intent === 'interval') {
      return {
        benchId: form.benchId,
        edit: { kind: 'interval', seconds: form.seconds },
      };
    }
    return {
      benchId: form.benchId,
      edit: { kind: form.intent, name: form.name },
    };
  }
}
