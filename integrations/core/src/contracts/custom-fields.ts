import { z } from 'zod';

import type { SiteLogin } from '#src/contracts/site-login/site-login.ts';

/** A field a person can map onto Dash's priority or due date, in any tracker's terms. */
export const mappableFieldSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: z
    .enum(['choice', 'date'])
    .describe('`choice` takes one of a set of values, `date` takes a day.'),
  options: z
    .array(z.string())
    .describe('The values of a choice field, in the tracker’s order.'),
});

export type MappableField = z.infer<typeof mappableFieldSchema>;

/**
 * An extension for trackers whose Projects hold user-defined fields, read through an installation
 * of the provider's app.
 */
export interface CustomFieldReader {
  /**
   * The mappable fields of each Project, one list per id in the order asked. A `user` account's
   * Projects are read with `projectsToken`. A Project that can't be read fails the whole read.
   */
  listCustomFields(query: {
    installationId: string;
    account: { kind: 'organization' | 'user' };
    projectsToken?: string;
    projectIds: readonly string[];
  }): Promise<readonly (readonly MappableField[])[]>;
}

/**
 * An extension for trackers whose fields belong to a site, read with a login for it.
 */
export interface SiteFieldReader {
  /** With `spaceKey`, leaves out the fields the tracker says don't apply to that space. */
  mappableFields(
    query: { site: string; spaceKey?: string } & SiteLogin,
  ): Promise<readonly MappableField[]>;
}
