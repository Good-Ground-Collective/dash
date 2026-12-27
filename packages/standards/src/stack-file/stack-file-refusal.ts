import { z } from 'zod';

const stackFileRefusalProps = z.object({
  message: z.string(),
  path: z.string().default(''),
});

/** Thrown while a stack file's text is read, and turned into a problem before the reader answers. Its message and path never hold a value from the file. */
export class StackFileRefusal extends Error {
  override name = 'StackFileRefusal';
  readonly path: string;

  constructor(props: z.input<typeof stackFileRefusalProps>) {
    const { message, path } = stackFileRefusalProps.parse(props);

    super(message);
    this.path = path;
  }
}
