import type { MappableField, SiteFieldReader } from '@dash/integrations-core';
import { z } from 'zod';

import { jiraFetchSchema } from '#src/contracts/jira-connection.ts';
import { HttpJiraFieldLookup } from '#src/services/jira-field-lookup/jira-field-lookup.ts';

const jiraSiteFieldReaderPropsSchema = z.object({ fetch: jiraFetchSchema });

/** Lists a Jira site's mappable fields with the credentials each query carries. */
export class JiraSiteFieldReader implements SiteFieldReader {
  private readonly fetcher: typeof fetch;

  constructor(
    props: z.input<typeof jiraSiteFieldReaderPropsSchema> = {
      fetch: undefined,
    },
  ) {
    this.fetcher = jiraSiteFieldReaderPropsSchema.parse(props).fetch;
  }

  async mappableFields(
    query: Parameters<SiteFieldReader['mappableFields']>[0],
  ): Promise<MappableField[]> {
    const { spaceKey, ...credentials } = query;
    return new HttpJiraFieldLookup({
      ...credentials,
      fetch: this.fetcher,
    }).mappableFields({ spaceKey });
  }
}
