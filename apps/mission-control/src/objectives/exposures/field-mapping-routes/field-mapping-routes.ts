import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import {
  fieldMappingFieldsQuerySchema,
  fieldMappingFieldsSchema,
} from '#src/objectives/contracts/field-mapping.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { FieldMappingFields } from '#src/objectives/services/field-mapping-fields/field-mapping-fields.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const fieldMappingRoutesPropsSchema = z.object({
  fields: z.custom<FieldMappingFields>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/**
 * What the field mapping settings offer to choose from, for the active workspace’s GitHub
 * connections and the signed-in person’s Jira sites; any other connection answers 404:
 * - `GET /objectives/field-mapping/fields?connectionId&scopeNodeId`: the mappable fields of one
 *   GitHub organization or Jira space, listed by the tracker as it is asked.
 */
export class FieldMappingRoutes {
  private readonly fields: FieldMappingFields;
  private readonly members: SignedInMember;

  constructor(props: z.input<typeof fieldMappingRoutesPropsSchema>) {
    const parsed = fieldMappingRoutesPropsSchema.parse(props);
    this.fields = parsed.fields;
    this.members = new SignedInMember(parsed);
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/objectives/field-mapping/fields',
      {
        schema: {
          querystring: fieldMappingFieldsQuerySchema,
          response: { 200: fieldMappingFieldsSchema },
        },
      },
      async (request) => {
        const member = await this.members.inActiveWorkspace(request);
        if (member === null) {
          throw new ObjectivesSignInRequiredError();
        }
        const fields = await this.fields.list({
          ...request.query,
          userId: member.userId,
          workspaceId: member.workspaceId,
        });
        return { fields: [...fields] };
      },
    );
  }
}
