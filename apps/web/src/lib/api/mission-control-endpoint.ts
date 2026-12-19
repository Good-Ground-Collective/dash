import { z } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

/** A response body as JSON. An empty body or one that isn't JSON, such as a proxy's error page, fails to parse. */
export const jsonTextSchema = z.string().transform((value, context) => {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed;
  } catch {
    context.addIssue({ code: 'custom', message: 'The body is not JSON' });
    return z.NEVER;
  }
});

export const missionControlBaseUrlSchema = z.url({ protocol: /^https?$/u });

export const missionControlEndpointPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
});

export type MissionControlEndpointProps = z.input<
  typeof missionControlEndpointPropsSchema
>;

const failureSchema = z.object({
  code: z.string().optional(),
  message: z.string().optional(),
});

/** Where a Mission Control client sends requests, and how it reads a refusal. Shared by every client. */
export class MissionControlEndpoint {
  private readonly base: URL;

  constructor(props: MissionControlEndpointProps) {
    this.base = new URL(missionControlEndpointPropsSchema.parse(props).baseUrl);
    if (!this.base.pathname.endsWith('/')) this.base.pathname += '/';
  }

  /** `path` under the base URL, which may itself carry a path prefix. */
  url(path: string): URL {
    return new URL(path, this.base);
  }

  /** Parses a 2xx answer's JSON body with `schema`, rejecting a body that isn't JSON. Any other answer rejects with a `MissionControlError` carrying Mission Control's code and message. */
  async read<T>(props: {
    path: string;
    response: Response;
    schema: z.ZodType<T>;
  }): Promise<T> {
    const text = jsonTextSchema.safeParse(await props.response.text());
    const body = text.success ? text.data : null;

    if (!props.response.ok) {
      const failure = failureSchema.safeParse(body);
      throw new MissionControlError({
        path: props.path,
        status: props.response.status,
        code: failure.success ? failure.data.code : undefined,
        message: failure.success ? failure.data.message : undefined,
      });
    }
    if (!text.success) {
      throw new MissionControlError({
        path: props.path,
        status: props.response.status,
        message: 'Mission Control answered with a body that is not JSON',
      });
    }
    return props.schema.parse(body);
  }

  /**
   * Accepts a 2xx answer with no body to read, such as 204. Any other answer rejects like `read`
   * does.
   */
  async readNoContent(props: {
    path: string;
    response: Response;
  }): Promise<void> {
    if (props.response.ok) return;
    await this.read({ ...props, schema: z.never() });
  }
}
