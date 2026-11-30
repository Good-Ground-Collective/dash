import { z } from 'zod';

/** An http(s) URL. Anything else, such as `javascript:`, is rejected so a bad answer never becomes an href or image source. */
export const webUrlSchema = z.url({ protocol: /^https?$/u });
