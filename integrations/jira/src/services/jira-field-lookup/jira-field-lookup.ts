import { z } from 'zod';

import { jiraConnectionPropsSchema } from '#src/contracts/jira-connection.ts';
import type { JiraEngineerFieldIds } from '#src/contracts/jira-engineer-reader.ts';
import {
  JiraResponseUnreadableError,
  JiraUnreachableError,
} from '#src/errors.ts';
import { JiraResponseFailure } from '#src/services/jira-response/jira-response-failure.ts';

const jiraFieldListSchema = z.array(
  z.object({
    id: z.string().min(1),
    name: z.string(),
    custom: z.boolean().default(false),
  }),
);

const ideaFieldName = 'Engineer';
const epicFieldName = 'Assigned Engineer';

/** Finds the ids of the custom fields that hold an engineer. */
export interface JiraFieldLookup {
  /** An id is undefined when the field name matches zero or several fields. */
  engineerFields(): Promise<JiraEngineerFieldIds>;
}

/** Finds the ids of the "Engineer" (idea) and "Assigned Engineer" (epic) custom fields by name through `GET /rest/api/3/field`, matching names case-insensitively. Zero or several matches give no id, never an error. */
export class HttpJiraFieldLookup implements JiraFieldLookup {
  private readonly site: string;
  private readonly authorization: string;
  private readonly fetcher: typeof fetch;

  constructor(props: z.input<typeof jiraConnectionPropsSchema>) {
    const valid = jiraConnectionPropsSchema.parse(props);
    this.site = valid.site;
    this.fetcher = valid.fetch;
    this.authorization = `Basic ${Buffer.from(`${valid.email}:${valid.token}`).toString('base64')}`;
  }

  async engineerFields(): Promise<JiraEngineerFieldIds> {
    const fields = await this.list();
    return {
      idea: HttpJiraFieldLookup.onlyIdNamed({ fields, name: ideaFieldName }),
      epic: HttpJiraFieldLookup.onlyIdNamed({ fields, name: epicFieldName }),
    };
  }

  private async list(): Promise<z.infer<typeof jiraFieldListSchema>> {
    let response: Response;

    try {
      response = await this.fetcher(`https://${this.site}/rest/api/3/field`, {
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
      return jiraFieldListSchema.parse(await response.json());
    } catch (cause) {
      throw new JiraResponseUnreadableError({ site: this.site, cause });
    }
  }

  private static onlyIdNamed(props: {
    fields: z.infer<typeof jiraFieldListSchema>;
    name: string;
  }): string | undefined {
    const wanted = props.name.toLowerCase();
    const matches = props.fields.filter(
      ({ custom, name }) => custom && name.toLowerCase() === wanted,
    );
    return matches.length === 1 ? matches[0]?.id : undefined;
  }
}
