import { z } from 'zod';

export const appIdPattern = /^[A-Z0-9]{10}\.[A-Za-z0-9.-]+$/u;

export const appSiteAssociationPropsSchema = z.object({
  appIds: z.array(z.string().regex(appIdPattern)),
});

export type AppSiteAssociationProps = z.input<
  typeof appSiteAssociationPropsSchema
>;
