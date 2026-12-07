import type { z } from 'zod';

import {
  type BodyFormatDefinitionProps,
  bodyFormatDefinitionPropsSchema,
} from '#src/bodies/body-format-definition-props.js';

/** One body format at its current version. A body is a document, not a message, so it has a schema and no envelope. */
export class BodyFormatDefinition<
  const Name extends string,
  Schema extends z.ZodObject,
> {
  readonly name: Name;
  readonly version: string;
  readonly schema: Schema;

  constructor(props: BodyFormatDefinitionProps<Name, Schema>) {
    const { version } = bodyFormatDefinitionPropsSchema.parse(props);

    this.name = props.name;
    this.version = version;
    this.schema = props.schema;
  }
}
