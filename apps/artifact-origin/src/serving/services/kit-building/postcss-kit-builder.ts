import postcss from 'postcss';

import type { KitBuilder } from '#src/serving/services/kit-building/kit-builder.ts';

const tokenSelector =
  /^\[data-theme=(['"])[\w-]+\1\](?:\[data-mode=(['"])[\w-]+\2\])?$/u;
const fontProperty = /^--font-/u;
const namedFont = /^['"]/u;

/**
 * Copies from each theme file the blocks that set a theme's tokens, `[data-theme='…']` and `[data-theme='…'][data-mode='dark']`. Everything that styles Dash's own pages, such as `h1`, `.pill` and `:root[data-theme] …` rules, stays behind, as do font imports. The prose styles follow the tokens untouched. A font token keeps only its system fallbacks, so a frame never loads a font from anywhere.
 */
export class PostcssKitBuilder implements KitBuilder {
  build(props: { themeFiles: readonly string[]; proseCss: string }): string {
    const kit = postcss.root();
    for (const themeFile of props.themeFiles) {
      postcss.parse(themeFile).each((node) => {
        if (node.type === 'rule' && PostcssKitBuilder.setsTokens(node)) {
          kit.append(PostcssKitBuilder.withSystemFonts(node.clone()));
        }
      });
    }
    kit.append(postcss.parse(props.proseCss).nodes);
    return kit.toString();
  }

  private static setsTokens(rule: postcss.Rule): boolean {
    return rule.selectors.every((selector) =>
      tokenSelector.test(selector.trim()),
    );
  }

  private static withSystemFonts(rule: postcss.Rule): postcss.Rule {
    rule.walkDecls(fontProperty, (declaration) => {
      declaration.value = declaration.value
        .split(',')
        .map((family) => family.trim())
        .filter((family) => !namedFont.test(family))
        .join(', ');
    });
    return rule;
  }
}
