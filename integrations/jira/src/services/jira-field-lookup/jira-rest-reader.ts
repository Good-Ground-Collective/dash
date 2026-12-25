import { z } from 'zod';

import { jiraConnectionPropsSchema } from '#src/contracts/jira-connection.ts';
import {
  JiraResponseUnreadableError,
  JiraUnreachableError,
} from '#src/errors.ts';
import { JiraResponseFailure } from '#src/services/jira-response/jira-response-failure.ts';

/**
 * More pages than any site's priorities, contexts or options fill, so a server that never says it
 * is done can't hold a read forever.
 */
const maxPages = 100;

/** Reads a site's REST API, answering each failure with the Jira error that names it. */
export interface JiraRestReader {
  /** `path` is what follows `/rest/api/3`. */
  get<Schema extends z.ZodType>(
    path: string,
    schema: Schema,
  ): Promise<z.output<Schema>>;
  /** Every value of a paged list, however many pages Jira splits it into. */
  every<Schema extends z.ZodType>(
    path: string,
    item: Schema,
  ): Promise<z.output<Schema>[]>;
}

export class HttpJiraRestReader implements JiraRestReader {
  private readonly site: string;
  private readonly authorization: string;
  private readonly fetcher: typeof fetch;

  constructor(props: z.input<typeof jiraConnectionPropsSchema>) {
    const valid = jiraConnectionPropsSchema.parse(props);
    this.site = valid.site;
    this.fetcher = valid.fetch;
    this.authorization = `Basic ${Buffer.from(`${valid.email}:${valid.token}`).toString('base64')}`;
  }

  async get<Schema extends z.ZodType>(
    path: string,
    schema: Schema,
  ): Promise<z.output<Schema>> {
    let response: Response;

    try {
      response = await this.fetcher(`https://${this.site}/rest/api/3${path}`, {
        headers: {
          authorization: this.authorization,
          accept: 'application/json',
        },
      });
    } catch (cause) {
      throw new JiraUnreachableError({ site: this.site, cause });
    }

    const failure = await JiraResponseFailure.failureOf({
      response,
      site: this.site,
    });
    if (failure !== null) {
      throw failure;
    }

    try {
      return schema.parse(await response.json());
    } catch (cause) {
      throw new JiraResponseUnreadableError({ site: this.site, cause });
    }
  }

  async every<Schema extends z.ZodType>(
    path: string,
    item: Schema,
  ): Promise<z.output<Schema>[]> {
    const pageSchema = z.object({
      values: z.array(item),
      isLast: z.boolean().default(true),
    });
    const values: z.output<Schema>[] = [];

    for (let page = 0; page < maxPages; page += 1) {
      const next = await this.get(
        `${path}?startAt=${String(values.length)}`,
        pageSchema,
      );
      values.push(...next.values);
      if (next.isLast || next.values.length === 0) {
        return values;
      }
    }
    throw new JiraResponseUnreadableError({
      site: this.site,
      cause: new RangeError(
        `${path} did not end within ${String(maxPages)} pages`,
      ),
    });
  }
}
