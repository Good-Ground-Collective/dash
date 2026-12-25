import {
  agentArtifactKinds,
  agentArtifactWidths,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

const reportedAtSchema = z.iso.datetime({ offset: true });

const thumbnailsSchema = z
  .object({
    compact: z.string().optional(),
    wide: z.string().optional(),
  })
  .describe(
    'The URL of the thumbnail rendered at each width. A width with no finished render is absent.',
  );

export const artifactLibraryVariantSchema = z.object({
  key: z.string(),
  label: z.string(),
  description: z.string().optional(),
  thumbnails: thumbnailsSchema,
});

export const artifactLibraryItemSchema = z.object({
  artifactId: z.uuid(),
  versionId: z.uuid().describe('The newest accepted version.'),
  title: z.string().describe('The title of the newest accepted version.'),
  kind: z.enum(agentArtifactKinds),
  widths: z.array(z.enum(agentArtifactWidths)),
  version: z.number().int().describe('The newest accepted version.'),
  versions: z.number().int().describe('How many accepted versions it has.'),
  reportedAt: reportedAtSchema.describe(
    'When the newest accepted version was reported.',
  ),
  openComments: z.number().int(),
  agent: z
    .string()
    .optional()
    .describe('The name of the agent account that reported the artifact.'),
  ticket: z
    .string()
    .optional()
    .describe(
      'The ticket the newest accepted version names. Absent when it names none.',
    ),
  thumbnails: thumbnailsSchema.describe(
    'The thumbnails of the first variant of the newest accepted version.',
  ),
});

export const artifactLibraryListSchema = z.object({
  artifacts: z.array(artifactLibraryItemSchema),
  next: z
    .string()
    .nullable()
    .describe('The `cursor` of the next page, or null on the last page.'),
});

const linksSchema = z
  .object({
    repository: z.string().optional(),
    branch: z.string().optional(),
    ticket: z.string().optional(),
    pullRequest: z.string().optional(),
  })
  .nullable();

export const artifactLibraryVersionSchema = z.object({
  versionId: z.uuid(),
  version: z.number().int(),
  title: z.string(),
  kind: z.enum(agentArtifactKinds),
  widths: z.array(z.enum(agentArtifactWidths)),
  links: linksSchema,
  reportedAt: reportedAtSchema,
  variants: z.array(artifactLibraryVariantSchema),
});

export const artifactLibraryDetailSchema = z.object({
  artifactId: z.uuid(),
  title: z.string().describe('The title of the newest accepted version.'),
  kind: z.enum(agentArtifactKinds),
  openComments: z.number().int(),
  agent: z
    .string()
    .optional()
    .describe('The name of the agent account that reported the artifact.'),
  openQuestionId: z
    .uuid()
    .nullable()
    .describe(
      'The open question that shows this artifact, if there is one asked by an account the reader owns.',
    ),
  versions: z
    .array(artifactLibraryVersionSchema)
    .describe('The accepted versions, oldest first.'),
});

export type ArtifactLibraryItem = z.infer<typeof artifactLibraryItemSchema>;
export type ArtifactLibraryList = z.infer<typeof artifactLibraryListSchema>;
export type ArtifactLibraryDetailResponse = z.infer<
  typeof artifactLibraryDetailSchema
>;
