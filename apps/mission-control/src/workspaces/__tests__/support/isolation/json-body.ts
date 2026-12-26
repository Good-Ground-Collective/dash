import type { z } from 'zod';

/** A body as it travels in a request or an answer. */
export type JsonBody = z.core.util.JSONType;
