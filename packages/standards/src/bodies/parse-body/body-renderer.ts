import { renderBugReport } from '#src/bodies/bug-report/bug-report-renderer.js';
import { renderLayeredBody } from '#src/bodies/layered-body/layered-body-renderer.js';
import { type ParsedBody } from '#src/bodies/parse-body/body-parser.js';
import { renderPullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-renderer.js';

/** Renders a body of any format back to markdown with the renderer of its own format. */
export interface BodyRenderer {
  render(body: ParsedBody): string;
}

export class FormatDispatchingBodyRenderer implements BodyRenderer {
  render(body: ParsedBody): string {
    switch (body.format) {
      case 'bug-report':
        return renderBugReport(body);
      case 'pull-request-body':
        return renderPullRequestBody(body);
      case 'layered-body':
        return renderLayeredBody(body);
    }
  }
}

export const bodyRenderer: BodyRenderer = new FormatDispatchingBodyRenderer();

/** Renders a body parsed by `parseBody`. `renderBody(parseBody(x, hint))` is `x`. */
export const renderBody = bodyRenderer.render.bind(bodyRenderer);
