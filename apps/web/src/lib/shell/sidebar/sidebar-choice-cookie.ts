import { z } from 'zod';

const sidebarChoiceSchema = z.enum(['collapsed', 'expanded']);

export type SidebarChoice = z.infer<typeof sidebarChoiceSchema>;

/** Whether a person keeps the desktop sidebar collapsed or expanded, as a cookie so the server can render that width on first paint. */
export interface SidebarChoiceCookie {
  readonly name: string;
  /** The choice the cookie holds. No cookie, or one that says anything else, is collapsed. */
  parse(raw: string | undefined): SidebarChoice;
}

export class ZodSidebarChoiceCookie implements SidebarChoiceCookie {
  readonly name = 'dash-sidebar';

  parse(raw: string | undefined): SidebarChoice {
    return sidebarChoiceSchema.catch('collapsed').parse(raw);
  }
}

export const sidebarChoiceCookie: SidebarChoiceCookie =
  new ZodSidebarChoiceCookie();
