import { z } from 'zod';
import type {
  ArtifactSheet,
  ArtifactSheetRequest,
  SheetOpener,
} from '#lib/artifacts/artifact-sheet.ts';
import type { StudioDialog } from '#lib/artifacts/studio/dialog/studio-dialog.ts';
import { StudioRoutes } from '#lib/artifacts/studio/studio-routes.ts';

export const pageQuestionArtifactOpenerPropsSchema = z.object({
  dialog: z
    .custom<StudioDialog | null>()
    .describe('The dialog of the page, `null` where it offers none.'),
  sheet: z.custom<Pick<ArtifactSheet, 'open'>>(
    (value) => value instanceof Object && 'open' in value,
  ),
  visit: z
    .custom<(href: string) => void>((value) => value instanceof Function)
    .describe('Goes to another page of Dash.'),
});

export type PageQuestionArtifactOpenerProps = z.input<
  typeof pageQuestionArtifactOpenerPropsSchema
>;

/** Shows the artifact a question asks about. */
export interface QuestionArtifactOpener {
  open(props: {
    request: ArtifactSheetRequest;
    trigger: SheetOpener;
    phone: boolean;
  }): void;
}

/**
 * Open goes to Studio on a desktop screen, in the page's dialog where it offers one, and to the
 * sheet on a phone.
 */
export class PageQuestionArtifactOpener implements QuestionArtifactOpener {
  private readonly dialog: StudioDialog | null;
  private readonly sheet: Pick<ArtifactSheet, 'open'>;
  private readonly visit: (href: string) => void;

  constructor(props: PageQuestionArtifactOpenerProps) {
    const valid = pageQuestionArtifactOpenerPropsSchema.parse(props);
    this.dialog = valid.dialog;
    this.sheet = valid.sheet;
    this.visit = valid.visit;
  }

  open(props: {
    request: ArtifactSheetRequest;
    trigger: SheetOpener;
    phone: boolean;
  }): void {
    const { request, trigger, phone } = props;
    if (!StudioRoutes.opensStudio({ phone })) {
      this.sheet.open(request, trigger);
      return;
    }
    if (this.dialog?.open(request, trigger) === true) return;
    this.visit(StudioRoutes.href(request));
  }
}
