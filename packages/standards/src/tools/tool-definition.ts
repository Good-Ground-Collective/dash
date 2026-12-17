import type { z } from 'zod';

import {
  type ToolDefinitionProps,
  toolDefinitionPropsSchema,
} from '#src/tools/tool-definition-props.js';

/** One tool an agent can call, at its current version. A tool has no envelope: it takes an input object and returns an output object, both plain objects so every tool host accepts them. */
export class ToolDefinition<
  const Name extends string,
  Input extends z.ZodObject,
  Output extends z.ZodObject,
> {
  readonly name: Name;
  readonly version: string;
  readonly input: Input;
  readonly output: Output;

  constructor(props: ToolDefinitionProps<Name, Input, Output>) {
    const { version } = toolDefinitionPropsSchema.parse(props);

    this.name = props.name;
    this.version = version;
    this.input = props.input;
    this.output = props.output;
  }
}
