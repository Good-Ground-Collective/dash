import { z } from 'zod';

import {
  jiraContextMappingSchema,
  jiraFieldOptionSchema,
} from '#src/contracts/jira-field-responses.ts';
import { JiraAccessRefusedError, JiraRequestFailedError } from '#src/errors.ts';
import type { JiraRestReader } from '#src/services/jira-field-lookup/jira-rest-reader.ts';

/**
 * Whether a custom field applies where it was asked about, and the context that holds its values
 * there.
 */
export interface JiraFieldScope {
  applies: boolean;
  contextId?: string;
}

/**
 * The contexts that decide which spaces a custom field applies to and which values it takes there.
 */
export interface JiraFieldContexts {
  /** In a space, its own context or else the global one; without a space, the global one. */
  scopeOf(props: {
    fieldId: string;
    projectId: string | undefined;
  }): Promise<JiraFieldScope>;
  /** The values that can still be chosen. */
  optionsOf(props: { fieldId: string; contextId: string }): Promise<string[]>;
}

const httpJiraFieldContextsPropsSchema = z.object({
  rest: z.custom<JiraRestReader>(),
});

/**
 * Jira shows contexts only to people who may administer it, and has none for some fields. Where
 * it won't say, a field is taken to apply and to have no listed values. Once Jira refuses the
 * person, later reads aren't sent; those already in flight finish.
 */
export class HttpJiraFieldContexts implements JiraFieldContexts {
  private readonly rest: JiraRestReader;
  private refused = false;

  constructor(props: z.input<typeof httpJiraFieldContextsPropsSchema>) {
    this.rest = httpJiraFieldContextsPropsSchema.parse(props).rest;
  }

  async scopeOf(props: {
    fieldId: string;
    projectId: string | undefined;
  }): Promise<JiraFieldScope> {
    const mappings = await this.everyUnlessWithheld(
      `/field/${encodeURIComponent(props.fieldId)}/context/projectmapping`,
      jiraContextMappingSchema,
    );
    if (mappings === null) {
      return { applies: true };
    }

    const own =
      props.projectId === undefined
        ? undefined
        : mappings.find(({ projectId }) => projectId === props.projectId);
    const context =
      own ??
      mappings.find(({ isGlobalContext }) => isGlobalContext) ??
      (props.projectId === undefined ? mappings[0] : undefined);
    if (context === undefined) {
      return { applies: props.projectId === undefined };
    }
    return { applies: true, contextId: context.contextId };
  }

  async optionsOf(props: {
    fieldId: string;
    contextId: string;
  }): Promise<string[]> {
    const options = await this.everyUnlessWithheld(
      `/field/${encodeURIComponent(props.fieldId)}/context/${encodeURIComponent(props.contextId)}/option`,
      jiraFieldOptionSchema,
    );
    return (options ?? [])
      .filter(({ disabled }) => !disabled)
      .map(({ value }) => value);
  }

  /** Every value of a paged list, or null when Jira won't say. */
  private async everyUnlessWithheld<
    Schema extends Parameters<JiraRestReader['every']>[1],
  >(path: string, item: Schema) {
    if (this.refused) {
      return null;
    }
    try {
      return await this.rest.every(path, item);
    } catch (error) {
      if (error instanceof JiraAccessRefusedError && error.status === 403) {
        this.refused = true;
        return null;
      }
      if (
        error instanceof JiraRequestFailedError &&
        (error.status === 400 || error.status === 404)
      ) {
        return null;
      }
      throw error;
    }
  }
}
