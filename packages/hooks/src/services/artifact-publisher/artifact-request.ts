import {
  agentArtifactKinds,
  agentArtifactWidths,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

function commaListSchema<List extends z.ZodType<unknown, string[]>>(
  list: List,
) {
  return z
    .string()
    .transform((value) => value.split(',').map((entry) => entry.trim()))
    .pipe(list);
}

/** One `--variant KEY=LABEL=FILE` argument: the key runs to the first `=` and the file starts after the last. */
export const variantArgumentSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,32}=.+=.+$/u)
  .transform((value) => ({
    key: value.slice(0, value.indexOf('=')),
    label: value.slice(value.indexOf('=') + 1, value.lastIndexOf('=')),
    file: value.slice(value.lastIndexOf('=') + 1),
  }));

/** Who a published artifact is for. An artifact published without one is for the record. */
export const artifactAudiences = ['owner', 'record'] as const;

export const artifactAudienceSchema = z.enum(artifactAudiences);

/**
 * What one artifact publish asks for, whether it came from the command line of `dash-hooks
 * artifact` or from a `publish_artifact` call.
 */
export const artifactRequestSchema = z.object({
  kind: z.enum(agentArtifactKinds),
  widths: commaListSchema(
    z.array(z.enum(agentArtifactWidths)).min(1).max(2),
  ).refine((widths) => new Set(widths).size === widths.length, {
    error: 'Give each width once',
  }),
  title: z.string().min(1).max(200),
  variants: z
    .array(
      z.object({
        key: z.string(),
        label: z.string().min(1).max(200),
        description: z.string().min(1).max(500).optional(),
        file: z.string().min(1),
        readFrom: z
          .string()
          .min(1)
          .optional()
          .describe(
            'The path the bytes are read from when it differs from `file`, which still names the file in messages.',
          ),
      }),
    )
    .min(1)
    .max(4)
    .refine(
      (variants) =>
        new Set(variants.map(({ key }) => key)).size === variants.length,
      { error: 'Give each variant key once' },
    ),
  artifactId: z.uuid().optional(),
  audience: artifactAudienceSchema.optional(),
  agentId: z.string().min(1).max(256).optional(),
  addresses: commaListSchema(z.array(z.uuid()).max(50)).optional(),
  links: z.object({
    repository: z.string().min(1).max(256).optional(),
    branch: z.string().min(1).max(256).optional(),
    ticket: z.string().min(1).max(512).optional(),
    epic: z.string().min(1).max(512).optional(),
    initiative: z.string().min(1).max(512).optional(),
    pullRequest: z.string().min(1).max(512).optional(),
  }),
});

export type ArtifactRequest = z.output<typeof artifactRequestSchema>;
