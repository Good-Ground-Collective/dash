import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import {
  fieldMappingFieldsQuerySchema,
  fieldMappingFieldsSchema,
} from '#src/objectives/contracts/field-mapping.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { FieldMappingFields } from '#src/objectives/services/field-mapping-fields/field-mapping-fields.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

const fieldMappingRoutesPropsSchema = z.object({
  fields: z.custom<FieldMappingFields>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/**
 * What the field mapping settings offer to choose from, for the signed-in person’s connections
 * only; a connection of anyone else’s answers 404:
 * - `GET /objectives/field-mapping/fields?connectionId&scopeNodeId`: the mappable fields of one
 *   GitHub organization or Jira space, listed by the tracker as it is asked.
 */
export class FieldMappingRoutes {
  private readonly fields: FieldMappingFields;
  private readonly person: SignedInPerson;

  constructor(props: z.input<typeof fieldMappingRoutesPropsSchema>) {
    const parsed = fieldMappingRoutesPropsSchema.parse(props);
    this.fields = parsed.fields;
    this.person = new SignedInPerson({ identity: parsed.identity });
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
        const userId = await this.signedIn(request);
        const fields = await this.fields.list({ ...request.query, userId });
        return { fields: [...fields] };
      },
    );
  }

  private async signedIn(request: FastifyRequest): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new ObjectivesSignInRequiredError();
    }
    return userId;
  }
}
