import { z } from 'zod';

/**
 * The fields of a `needs-you.opened` event's data that a notification reads. Every field is
 * optional and a field of the wrong type reads as absent, so an item of a kind this code has
 * never seen still produces a notification instead of being dropped.
 */
export const needsYouOpenedDataSchema = z.object({
  id: z
    .string()
    .nullish()
    .catch(null)
    .describe(
      'The item id, which stays the same each time the item is announced',
    ),
  reportedBy: z
    .string()
    .nullish()
    .catch(null)
    .describe('The account the session reports as'),
  sessionId: z.string().nullish().catch(null),
  kind: z.string().nullish().catch(null),
  agentId: z.string().nullish().catch(null),
  question: z
    .object({ text: z.string() })
    .nullish()
    .catch(null)
    .describe('The question an agent asked, when it asked one'),
  where: z
    .object({ reporterName: z.string() })
    .nullish()
    .catch(null)
    .describe('The name the agent reports as'),
  workflow: z
    .object({
      repository: z.string().nullish().catch(null),
      name: z.string().nullish().catch(null),
    })
    .nullish()
    .catch(null)
    .describe('The workflow a `major_break` item is about'),
  asks: z
    .array(
      z.object({
        questionId: z.string().nullish().catch(null),
        permission: z
          .object({
            tool: z.string(),
            command: z.string(),
            expiresAt: z
              .string()
              .nullish()
              .catch(null)
              .describe('When the permission ask expires'),
          })
          .nullish()
          .catch(null)
          .describe('Set when the question asks permission to run a tool'),
        questions: z
          .array(
            z.object({
              question: z.string().nullish().catch(null),
              header: z.string().nullish().catch(null),
              multiSelect: z.boolean().nullish().catch(null),
              options: z
                .array(z.object({ label: z.string() }))
                .nullish()
                .catch(null),
            }),
          )
          .nullish()
          .catch(null)
          .describe('The questions a plain ask puts to the person'),
        artifacts: z
          .array(
            z.object({
              variants: z
                .array(
                  z.object({
                    thumbnails: z
                      .object({
                        compact: z.url().nullish().catch(null),
                      })
                      .nullish()
                      .catch(null),
                  }),
                )
                .nullish()
                .catch(null),
            }),
          )
          .nullish()
          .catch(null),
      }),
    )
    .nullish()
    .catch(null)
    .describe(
      'The open questions on the item, newest first. The newest one decides whether a permission ask is announced, and the first artifact variant carries the thumbnail a notification shows',
    ),
  mention: z
    .object({
      author: z.string().nullish().catch(null),
      excerpt: z.string().nullish().catch(null),
    })
    .nullish()
    .catch(null)
    .describe('The mention a `mention` item is about'),
});

export type NeedsYouOpenedData = z.infer<typeof needsYouOpenedDataSchema>;
