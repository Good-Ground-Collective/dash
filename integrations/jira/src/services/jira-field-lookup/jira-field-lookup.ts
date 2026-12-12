import { z } from 'zod';

import { jiraConnectionPropsSchema } from '#src/contracts/jira-connection.ts';
import type { JiraEngineerFieldIds } from '#src/contracts/jira-engineers.ts';
import {
  JiraResponseUnreadableError,
  JiraUnreachableError,
} from '#src/errors.ts';
import { JiraResponseCheck } from '#src/services/jira-search/jira-response-check.ts';

const jiraFieldListSchema = z.array(
  z.object({
    id: z.string().min(1),
    name: z.string(),
    custom: z.boolean().default(false),
  }),
);

const ideaFieldName = 'Engineer';
const epicFieldName = 'Assigned Engineer';

/** Finds the ids of the "Engineer" (idea) and "Assigned Engineer" (epic) custom fields by name through `GET /rest/api/3/field`, matching names case-insensitively. Zero or several matches give no id, never an error. */
export class JiraFieldLookup {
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
      idea: JiraFieldLookup.onlyIdNamed({ fields, name: ideaFieldName }),
      epic: JiraFieldLookup.onlyIdNamed({ fields, name: epicFieldName }),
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
    await JiraResponseCheck.ensureOk({ response, site: this.site });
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
