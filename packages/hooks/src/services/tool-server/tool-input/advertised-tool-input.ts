import type { StandardSchemaWithJSON } from '@modelcontextprotocol/server';
import { z } from 'zod';

import {
  type ToolArguments,
  toolArgumentsSchema,
} from '#src/services/tool-server/tool-input/tool-arguments.js';

const advertisedToolInputPropsSchema = z.object({
  schema: z.instanceof(z.ZodObject),
});

export type AdvertisedToolInputProps = z.input<
  typeof advertisedToolInputPropsSchema
>;

/**
 * A tool's input schema as the MCP server advertises it, without the server's own check of a
 * call. The server would refuse a bad call with one line and never run the cross-field checks,
 * so a tool takes the raw arguments and reports every problem together.
 */
export class AdvertisedToolInput implements StandardSchemaWithJSON<
  unknown,
  ToolArguments
> {
  // eslint-disable-next-line @typescript-eslint/naming-convention -- The Standard Schema specification names this member.
  readonly '~standard': StandardSchemaWithJSON<
    unknown,
    ToolArguments
  >['~standard'];

  constructor(props: AdvertisedToolInputProps) {
    const { schema } = advertisedToolInputPropsSchema.parse(props);

    this['~standard'] = {
      version: 1,
      vendor: 'dash-hooks',
      validate: (value) => {
        const parsed = toolArgumentsSchema.safeParse(value);

        return parsed.success
          ? { value: parsed.data }
          : { issues: parsed.error.issues };
      },
      jsonSchema: {
        input: (options) => schema['~standard'].jsonSchema.input(options),
        output: (options) => schema['~standard'].jsonSchema.output(options),
      },
    };
  }
}
