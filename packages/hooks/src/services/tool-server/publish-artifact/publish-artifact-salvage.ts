import { z } from 'zod';

import { publishArtifactCallSchema } from '#src/services/tool-server/publish-artifact/publish-artifact-call.js';
import type { ToolArguments } from '#src/services/tool-server/tool-input/tool-arguments.js';

const fieldsSchema = z.record(z.string(), z.json());

const readableSchema = publishArtifactCallSchema.partial();

/** What a `publish_artifact` call still says in the fields that can be read, and whether the two that say where the content is can be relied on. */
export interface SalvagedCall {
  readable: z.output<typeof readableSchema>;
  sourceReadable: boolean;
}

/**
 * Reads a call field by field, so a field that is wrong does not hide the checks on the others
 * and the agent hears every problem at once. A field with any problem in it, such as one entry of
 * `variants`, is treated as not given. The rule about giving either `path` or `variants` is left
 * out when either of them can't be read, rather than reported falsely.
 */
export class PublishArtifactSalvage {
  static from(args: ToolArguments): SalvagedCall {
    const fields = fieldsSchema.safeParse(args).data ?? {};
    const wrong = new Set(
      publishArtifactCallSchema
        .safeParse(args)
        .error?.issues.map(({ path }) => path[0]),
    );
    const kept = Object.fromEntries(
      Object.entries(fields).filter(([name]) => !wrong.has(name)),
    );

    return {
      readable: readableSchema.parse(kept),
      sourceReadable: !wrong.has('path') && !wrong.has('variants'),
    };
  }
}
