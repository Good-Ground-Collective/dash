import { agentArtifactKinds } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

const kindSchema = z
  .enum(agentArtifactKinds)
  .catch('html')
  .describe(
    'A kind this app was not written for reads as html: not a document.',
  );

const widthsSchema = z.array(z.enum(['compact', 'wide']));

const thumbnailsSchema = z
  .object({ compact: z.string().optional(), wide: z.string().optional() })
  .describe('The thumbnail URL at each width, absent until rendered.');

/** One artifact in the list: its newest accepted version as the list shows it. */
export const artifactLibraryItemSchema = z.object({
  artifactId: z.uuid(),
  versionId: z.uuid(),
  title: z.string(),
  kind: kindSchema,
  widths: widthsSchema,
  version: z.number().int(),
  versions: z.number().int(),
  reportedAt: z.coerce.date(),
  openComments: z.number().int(),
  agent: z.string().optional().describe('Absent when no agent is named.'),
  ticket: z.string().optional().describe('Absent when no ticket is named.'),
  thumbnails: thumbnailsSchema,
});

/** `GET /api/artifacts`. */
export const artifactLibraryListSchema = z.object({
  artifacts: z.array(artifactLibraryItemSchema),
  next: z
    .string()
    .nullable()
    .describe('The `cursor` of the next page, or null on the last page.'),
});

const variantSchema = z.object({
  key: z.string(),
  label: z.string(),
  description: z.string().optional(),
  thumbnails: thumbnailsSchema,
});

const linksSchema = z
  .object({
    repository: z.string().optional(),
    branch: z.string().optional(),
    ticket: z.string().optional(),
    pullRequest: z.string().optional(),
  })
  .nullable();

const versionSchema = z.object({
  versionId: z.uuid(),
  version: z.number().int(),
  title: z.string(),
  kind: kindSchema,
  widths: widthsSchema,
  links: linksSchema,
  reportedAt: z.coerce.date(),
  variants: z.array(variantSchema),
});

/** `GET /api/artifacts/:artifactId`. */
export const artifactLibraryDetailSchema = z.object({
  artifactId: z.uuid(),
  title: z.string(),
  kind: kindSchema,
  openComments: z.number().int(),
  agent: z.string().optional(),
  openQuestionId: z
    .uuid()
    .nullable()
    .describe('The open question that shows this artifact, if there is one.'),
  versions: z
    .array(versionSchema)
    .describe('The accepted versions, oldest first.'),
});

export type ArtifactLibraryItem = z.infer<typeof artifactLibraryItemSchema>;
export type ArtifactLibraryList = z.infer<typeof artifactLibraryListSchema>;
export type ArtifactLibraryDetail = z.infer<typeof artifactLibraryDetailSchema>;
