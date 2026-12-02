import type { Mention } from '@dash/integrations-core';

/** A stored mention deleted because a later version of it no longer names the person. */
export interface ForgottenMention {
  provider: Mention['provider'];
  externalId: string;
}
