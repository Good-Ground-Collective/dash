import { z } from 'zod';

import { StackProblemPath } from '#src/contracts/stack-file/stack-problem-path.js';

const stackFileRefusalProps = z.object({
  message: z.string(),
  segments: z.array(z.union([z.string(), z.number()])).default([]),
});

/** Thrown while a stack file's text is read, and turned into a problem before the reader answers. Its message and path never hold a value from the file. */
export class StackFileRefusal extends Error {
  override name = 'StackFileRefusal';
  readonly path: string;

  constructor(props: z.input<typeof stackFileRefusalProps>) {
    const { message, segments } = stackFileRefusalProps.parse(props);

    super(message);
    this.path = StackProblemPath.of(segments);
  }
}
