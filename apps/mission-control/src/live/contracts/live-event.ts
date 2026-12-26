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
          'The workspace of what the event is about, when it belongs to one. The stream then delivers it only to the streams the person opened while acting in that workspace, and only while they are a member of it; without it, to all of theirs',
        ),
    }),
    z.object({
      kind: z.literal('workspace'),
      workspaceId: z
        .uuid()
        .describe(
          'The workspace the event belongs to. The stream delivers it only to the members who opened it while acting in that workspace',
        ),
    }),
  ])
  .describe(
    'Who may receive the event: one person, in every workspace or only the one it names, or every member acting in one workspace. Used to filter the stream and never sent to the browser',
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

/** An event for one person about something of a workspace's, which reaches only their streams opened in it, while they are a member of it. */
export interface WorkspacePersonLiveEvent extends LiveEvent {
  audience: { kind: 'person'; userId: string; workspaceId: string };
}
