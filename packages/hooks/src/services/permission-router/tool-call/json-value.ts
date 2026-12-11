import type { z } from 'zod';

/** Any value JSON can carry. */
export type JsonValue = z.output<ReturnType<typeof z.json>>;
