import { vi } from 'vitest';
import { z } from 'zod';

const sentSearchSchema = z.object({
  jql: z.string(),
  nextPageToken: z.string().optional(),
});

/** The invented Jira site `example.atlassian.net` during a burst: every search page holds an issue updated long ago and says another page follows, so a read never reaches the end. */
export class BurstingJira {
  readonly fetch = vi.fn<typeof fetch>(async (input) =>
    Response.json(
      String(input).includes('/search/jql')
        ? {
            issues: [
              {
                id: '10',
                key: 'DL-10',
                fields: {
                  summary: 'Synthetic burst task',
                  updated: '2026-12-01T11:00:00.000Z',
                  comment: { comments: [], total: 0 },
                },
              },
            ],
            isLast: false,
            nextPageToken: 'more',
          }
        : { comments: [] },
    ),
  );

  /** How many minutes back each read began its search, in the order the reads were made. */
  windowMinutes(): number[] {
    return this.fetch.mock.calls.flatMap(([, init]) => {
      const sent = sentSearchSchema.parse(JSON.parse(String(init?.body)));
      if (sent.nextPageToken !== undefined) {
        return [];
      }
      const minutes = /updated >= -(?<minutes>\d+)m/u.exec(sent.jql)?.groups
        ?.minutes;
      return minutes === undefined ? [] : [Number(minutes)];
    });
  }
}
