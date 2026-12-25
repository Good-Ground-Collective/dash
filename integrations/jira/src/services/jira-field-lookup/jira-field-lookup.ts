import type { MappableField } from '@dash/integrations-core';
import type { z } from 'zod';

import type { jiraConnectionPropsSchema } from '#src/contracts/jira-connection.ts';
import type { JiraEngineerFieldIds } from '#src/contracts/jira-engineer-reader.ts';
import {
  type JiraField,
  jiraFieldListSchema,
  jiraPrioritySchema,
  jiraProjectSchema,
} from '#src/contracts/jira-field-responses.ts';
import {
  HttpJiraFieldContexts,
  type JiraFieldContexts,
} from '#src/services/jira-field-lookup/jira-field-contexts.ts';
import {
  HttpJiraRestReader,
  type JiraRestReader,
} from '#src/services/jira-field-lookup/jira-rest-reader.ts';

const ideaFieldName = 'Engineer';
const epicFieldName = 'Assigned Engineer';

const priorityFieldId = 'priority';
const dueDateFieldId = 'duedate';

/** Reads a site's fields. */
export interface JiraFieldLookup {
  /** An id is undefined when the field name matches zero or several fields. */
  engineerFields(): Promise<JiraEngineerFieldIds>;
  /**
   * The system Priority, the custom select fields, the system Due date and the custom date fields.
   * With `spaceKey`, custom fields Jira says don't apply to that space are left out.
   */
  mappableFields(props?: {
    spaceKey?: string | undefined;
  }): Promise<MappableField[]>;
}

/**
 * Reads fields through `GET /rest/api/3/field`. The "Engineer" (idea) and "Assigned Engineer"
 * (epic) custom fields are found by name, matched case-insensitively; zero or several matches give
 * no id, never an error.
 */
export class HttpJiraFieldLookup implements JiraFieldLookup {
  private readonly rest: JiraRestReader;

  constructor(props: z.input<typeof jiraConnectionPropsSchema>) {
    this.rest = new HttpJiraRestReader(props);
  }

  async engineerFields(): Promise<JiraEngineerFieldIds> {
    const fields = await this.list();
    return {
      idea: HttpJiraFieldLookup.onlyIdNamed({ fields, name: ideaFieldName }),
      epic: HttpJiraFieldLookup.onlyIdNamed({ fields, name: epicFieldName }),
    };
  }

  async mappableFields(
    props: { spaceKey?: string | undefined } = {},
  ): Promise<MappableField[]> {
    const fields = await this.list();
    const projectId =
      props.spaceKey === undefined
        ? undefined
        : await this.projectIdOf(props.spaceKey);
    const contexts = new HttpJiraFieldContexts({ rest: this.rest });
    const customOfType = (type: string) =>
      fields.filter(
        (field) =>
          field.custom &&
          field.schema?.type === type &&
          HttpJiraFieldLookup.isInScope({ field, projectId }),
      );

    const mappable = await this.priorityFields(fields);
    for (const field of customOfType('option')) {
      mappable.push(
        ...(await HttpJiraFieldLookup.selectField({
          contexts,
          field,
          projectId,
        })),
      );
    }
    for (const { id, name } of fields.filter(
      (field) => field.id === dueDateFieldId,
    )) {
      mappable.push({ id, name, kind: 'date', options: [] });
    }
    for (const field of customOfType('date')) {
      const applies =
        projectId === undefined ||
        (await contexts.applicationOf({ fieldId: field.id, projectId }))
          .applies;
      if (applies) {
        const { id, name } = field;
        mappable.push({ id, name, kind: 'date', options: [] });
      }
    }
    return mappable;
  }

  private async priorityFields(
    fields: readonly JiraField[],
  ): Promise<MappableField[]> {
    const priority = fields.find(({ id }) => id === priorityFieldId);
    if (priority === undefined) {
      return [];
    }
    const values = await this.rest.every(
      '/priority/search',
      jiraPrioritySchema,
    );
    return [
      {
        id: priority.id,
        name: priority.name,
        kind: 'choice',
        options: values.map(({ name }) => name),
      },
    ];
  }

  private async projectIdOf(spaceKey: string): Promise<string> {
    const project = await this.rest.get(
      `/project/${encodeURIComponent(spaceKey)}`,
      jiraProjectSchema,
    );
    return project.id;
  }

  private async list(): Promise<JiraField[]> {
    return this.rest.get('/field', jiraFieldListSchema);
  }

  private static async selectField(props: {
    contexts: JiraFieldContexts;
    field: JiraField;
    projectId: string | undefined;
  }): Promise<MappableField[]> {
    const { contexts, projectId } = props;
    const { id, name } = props.field;
    const { applies, contextId } = await contexts.applicationOf({
      fieldId: id,
      projectId,
    });
    if (!applies) {
      return [];
    }
    const options =
      contextId === undefined
        ? []
        : await contexts.optionsOf({ fieldId: id, contextId });
    return [{ id, name, kind: 'choice', options }];
  }

  private static isInScope(props: {
    field: JiraField;
    projectId: string | undefined;
  }): boolean {
    const owner = props.field.scope?.project?.id;
    return (
      owner === undefined ||
      props.projectId === undefined ||
      owner === props.projectId
    );
  }

  private static onlyIdNamed(props: {
    fields: readonly JiraField[];
    name: string;
  }): string | undefined {
    const wanted = props.name.toLowerCase();
    const matches = props.fields.filter(
      ({ custom, name }) => custom && name.toLowerCase() === wanted,
    );
    return matches.length === 1 ? matches[0]?.id : undefined;
  }
}
