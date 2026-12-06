import type { MarkdownIt } from 'markdown-it';

import { DiagramTally } from '#src/serving/services/markdown-rendering/diagram-tally.ts';
import type { MarkdownRule } from '#src/serving/services/markdown-rendering/markdown-rule.ts';

/** Turns a fenced `mermaid` block into the diagram source the frame's script draws, and counts it so the page knows to bring Mermaid. Any other fence keeps markdown-it's own rendering. */
export class MermaidFenceMarkdownRule implements MarkdownRule {
  install(converter: MarkdownIt): void {
    const original = converter.renderer.rules.fence;
    converter.renderer.rules.fence = (tokens, index, options, env, self) => {
      const token = tokens[index];
      const language = token?.info.trim().split(/\s+/u)[0];
      if (token === undefined || language !== 'mermaid') {
        return original === undefined
          ? self.renderToken(tokens, index, options)
          : original(tokens, index, options, env, self);
      }

      DiagramTally.add(env);
      return `<figure class="dash-diagram"><pre class="mermaid">${converter.utils.escapeHtml(token.content)}</pre></figure>\n`;
    };
  }
}
