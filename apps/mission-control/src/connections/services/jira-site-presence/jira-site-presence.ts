import {
  type ServiceAccountSignIn,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { z } from 'zod';

/** Tells whether a site address still leads to the Jira site it did. */
export interface JiraSitePresence {
  /** False too when the site gives no usable answer. */
  stands(props: { site: string; cloudId: string }): Promise<boolean>;
}

const tenantJiraSitePresencePropsSchema = z.object({
  signIn: z.custom<Pick<ServiceAccountSignIn, 'locate'>>(),
});

/** Asks the site's own address, with no login, which cloud id it has. */
export class TenantJiraSitePresence implements JiraSitePresence {
  private readonly signIn: Pick<ServiceAccountSignIn, 'locate'>;

  constructor(props: z.input<typeof tenantJiraSitePresencePropsSchema>) {
    this.signIn = tenantJiraSitePresencePropsSchema.parse(props).signIn;
  }

  async stands(props: { site: string; cloudId: string }): Promise<boolean> {
    try {
      const { cloudId } = await this.signIn.locate({ site: props.site });
      return cloudId === props.cloudId;
    } catch (error) {
      if (error instanceof SiteUnavailableError) {
        return false;
      }
      throw error;
    }
  }
}
