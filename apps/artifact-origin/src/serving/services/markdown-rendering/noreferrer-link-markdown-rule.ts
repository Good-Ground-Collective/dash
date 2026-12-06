import type { MarkdownIt } from 'markdown-it';

import type { MarkdownRule } from '#src/serving/services/markdown-rendering/markdown-rule.ts';

/** Marks every link `rel="noreferrer"`. A link whose address markdown-it refuses, such as `javascript:`, never becomes a link at all and stays the literal text it was written as. */
export class NoreferrerLinkMarkdownRule implements MarkdownRule {
  install(converter: MarkdownIt): void {
    const original = converter.renderer.rules.link_open;
    converter.renderer.rules.link_open = (
      tokens,
      index,
      options,
      env,
      self,
    ) => {
      tokens[index]?.attrSet('rel', 'noreferrer');
      return original === undefined
        ? self.renderToken(tokens, index, options)
        : original(tokens, index, options, env, self);
    };
  }
}
