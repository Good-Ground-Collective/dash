import { redirect } from '@sveltejs/kit';
import { NeedsYouPanelLink } from '#lib/needs-you/needs-you-panel-link.ts';

/** A question's Studio link, `/questions/<id>`. Until Studio renders there, following it opens the question stack, where the question waits. */
export class QuestionStudioLink {
  static load(): never {
    redirect(303, `/?${NeedsYouPanelLink.PARAM}=${NeedsYouPanelLink.OPEN}`);
  }
}
