import { z } from 'zod';

export const liveEventAudienceSchema = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('person'),
      userId: z.uuid(),
      workspaceId: z
        .uuid()
        .optional()
        .describe(
          'The workspace of what the event is about, named by Needs you events so a push reaches only its members',
        ),
    }),
    z.object({
      kind: z.literal('workspace'),
      workspaceId: z
        .uuid()
        .optional()
        .describe(
          'The workspace the event belongs to, absent when its publisher has not named one. The stream does not currently filter delivery by it, so with or without it the event reaches every signed-in person',
        ),
    }),
  ])
  .describe(
    'Who may receive the event: one person, or every member of the workspace. Used to filter the stream and never sent to the browser',
  );

export type LiveEventAudience = z.infer<typeof liveEventAudienceSchema>;

export const liveEventSchema = z.object({
  type: z
    .string()
    .regex(/^[\w.:-]+$/u)
    .describe('An SSE event name: no whitespace, so it cannot break the frame'),
  audience: liveEventAudienceSchema,
  data: z.json(),
});

export type LiveEvent = z.infer<typeof liveEventSchema>;
