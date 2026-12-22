import type { APIRequestContext } from '@playwright/test';

/** What a switch is posted with, such as the records to seed. */
export type SwitchOptions = Parameters<APIRequestContext['post']>[1];
