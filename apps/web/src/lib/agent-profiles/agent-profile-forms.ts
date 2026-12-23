import { z } from 'zod';

const flagSchema = z.stringbool();

const textAreaSchema = z
  .string()
  .transform((value) => value.replaceAll('\r\n', '\n'));

const nameSchema = z.object({ name: z.string() });
const detailsSchema = z.object({ name: z.string(), persona: textAreaSchema });
const personaEnabledSchema = z.object({ enabled: flagSchema });
const pluginSchema = z.object({
  plugin: z.string().min(1),
  enabled: flagSchema,
});
const benchSchema = z.object({
  benchId: z.string().min(1),
  assigned: flagSchema,
});
const defaultBenchSchema = z.object({ benchId: z.string().min(1) });
const lendTokenSchema = z.object({
  claudeTokenId: z.string().min(1),
  lent: flagSchema,
});
const pinTokenSchema = z.object({
  claudeTokenId: z.string().min(1),
  pinned: flagSchema,
});
const archiveSchema = z.object({ archived: flagSchema });
const filledSchema = z.string().trim().min(1);
const githubAppSchema = z.object({
  appId: filledSchema,
  slug: filledSchema,
  installationId: filledSchema,
  privateKey: textAreaSchema.pipe(filledSchema),
});

/** Reads the fields each agent form posts, answering `null` when one it needs is missing or invalid. */
export class AgentProfileForms {
  static create(data: FormData) {
    return AgentProfileForms.parse(nameSchema, data);
  }

  static details(data: FormData) {
    return AgentProfileForms.parse(detailsSchema, data);
  }

  static personaEnabled(data: FormData) {
    return AgentProfileForms.parse(personaEnabledSchema, data);
  }

  static plugin(data: FormData) {
    return AgentProfileForms.parse(pluginSchema, data);
  }

  static bench(data: FormData) {
    return AgentProfileForms.parse(benchSchema, data);
  }

  static defaultBench(data: FormData) {
    return AgentProfileForms.parse(defaultBenchSchema, data);
  }

  static lendToken(data: FormData) {
    return AgentProfileForms.parse(lendTokenSchema, data);
  }

  static pinToken(data: FormData) {
    return AgentProfileForms.parse(pinTokenSchema, data);
  }

  static archive(data: FormData) {
    return AgentProfileForms.parse(archiveSchema, data);
  }

  static githubApp(data: FormData) {
    return AgentProfileForms.parse(githubAppSchema, data);
  }

  private static parse<T>(schema: z.ZodType<T>, data: FormData): T | null {
    const parsed = schema.safeParse(Object.fromEntries(data));
    return parsed.success ? parsed.data : null;
  }
}
