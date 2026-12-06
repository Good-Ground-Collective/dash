import MarkdownIt from 'markdown-it';

import { DiagramTally } from '#src/serving/services/markdown-rendering/diagram-tally.ts';
import { HeadingAnchorMarkdownRule } from '#src/serving/services/markdown-rendering/heading-anchor-markdown-rule.ts';
import type { MarkdownRenderer } from '#src/serving/services/markdown-rendering/markdown-renderer.ts';
import { MermaidFenceMarkdownRule } from '#src/serving/services/markdown-rendering/mermaid-fence-markdown-rule.ts';
import { NoreferrerLinkMarkdownRule } from '#src/serving/services/markdown-rendering/noreferrer-link-markdown-rule.ts';
import type { RenderedMarkdown } from '#src/serving/services/markdown-rendering/rendered-markdown.ts';
import { TaskListMarkdownRule } from '#src/serving/services/markdown-rendering/task-list-markdown-rule.ts';

/** Converts with markdown-it: CommonMark plus tables, strikethrough, fenced code and task lists. Raw HTML is switched off, so a tag in the text is shown as text, and the converter's own check on link addresses stays on. */
export class MarkdownItMarkdownRenderer implements MarkdownRenderer {
  private readonly converter = new MarkdownIt({
    html: false,
    linkify: false,
    typographer: false,
  });

  constructor() {
    for (const rule of [
      new HeadingAnchorMarkdownRule(),
      new TaskListMarkdownRule(),
      new NoreferrerLinkMarkdownRule(),
      new MermaidFenceMarkdownRule(),
    ]) {
      rule.install(this.converter);
    }
  }

  render(props: { markdown: string }): RenderedMarkdown {
    const env = DiagramTally.start();
    const html = this.converter.render(props.markdown, env);
    return { html, hasDiagrams: DiagramTally.count(env) > 0 };
  }
}
