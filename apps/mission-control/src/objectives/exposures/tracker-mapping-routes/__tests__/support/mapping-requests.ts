import type { InjectOptions } from 'fastify';
import { z } from 'zod';

import { adaId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';

type Body = NonNullable<InjectOptions['payload']>;

const mappingRequestsPropsSchema = z.object({
  harness: z.custom<ObjectivesHarness>(
    (value) => value instanceof ObjectivesHarness,
  ),
});

/** Calls to the mapping routes, as Ada unless another person, or nobody, is named. */
export class MappingRequests {
  private readonly harness: ObjectivesHarness;

  constructor(props: z.input<typeof mappingRequestsPropsSchema>) {
    this.harness = mappingRequestsPropsSchema.parse(props).harness;
  }

  async send(options: InjectOptions, userId: string | null = adaId) {
    const app = await this.harness.start();
    return app.inject(
      userId === null
        ? options
        : { ...options, headers: ObjectivesHarness.cookie(userId) },
    );
  }

  async put(path: string, payload: Body, userId?: string) {
    return this.send(
      { method: 'PUT', url: `/objectives/mappings/${path}`, payload },
      userId,
    );
  }

  /** One call to each route on a mapping. */
  each(mappingId: string): InjectOptions[] {
    const url = `/objectives/mappings/${mappingId}`;
    const put = (path: string, payload: Body) => ({
      method: 'PUT' as const,
      url: `${url}/${path}`,
      payload,
    });
    return [
      { url },
      put('stages/review', { values: [] }),
      put('priority', { field: null }),
      put('priority/P1', { values: [] }),
      put('due-date', { field: null }),
    ];
  }
}
