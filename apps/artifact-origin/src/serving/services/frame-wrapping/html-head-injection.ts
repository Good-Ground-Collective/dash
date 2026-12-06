const prologue = /^(?:\s+|<!--[\s\S]*?-->|<!doctype[^>]*>)*/iu;
const gaps = /^(?:\s+|<!--[\s\S]*?-->)*/u;
const htmlTag = /^<html(?=[\s>/])(?:[^>"']|"[^"]*"|'[^']*')*>/iu;
const headTag = /^<head(?=[\s>/])(?:[^>"']|"[^"]*"|'[^']*')*>/iu;
const attribute = /\s+([^\s"'>/=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/gu;
const frameAttribute = /^data-(?:theme|mode|width)$/iu;

/**
 * Where agent-written HTML takes the injected prelude. The document's own start tags are found only at its start, past a doctype and comments, so markup inside a comment or a script is never mistaken for them. A document with no `<html>` or `<head>` gets them. The frame's attributes replace any the document set itself, so the theme and mode are always Dash's.
 */
export class HtmlHeadInjection {
  /** `html` with `attributes` on its `<html>` and `prelude` straight after its `<head>` opens. */
  static apply(props: {
    html: string;
    attributes: string;
    prelude: string;
  }): string {
    const text = props.html.replace(/^﻿/u, '');
    const opening = prologue.exec(text)?.[0] ?? '';
    const doctype = /<!doctype/iu.test(opening) ? '' : '<!doctype html>';
    const rest = text.slice(opening.length);

    const html = htmlTag.exec(rest)?.[0];
    if (html === undefined) {
      return `${doctype}${opening}${HtmlHeadInjection.withHead({
        start: `<html ${props.attributes}>`,
        rest,
        prelude: props.prelude,
      })}`;
    }
    return `${doctype}${opening}${HtmlHeadInjection.withHead({
      start: HtmlHeadInjection.withAttributes(html, props.attributes),
      rest: rest.slice(html.length),
      prelude: props.prelude,
    })}`;
  }

  private static withHead(props: {
    start: string;
    rest: string;
    prelude: string;
  }): string {
    const gap = gaps.exec(props.rest)?.[0] ?? '';
    const afterGap = props.rest.slice(gap.length);
    const head = headTag.exec(afterGap)?.[0];
    if (head === undefined) {
      return `${props.start}${gap}<head>${props.prelude}</head>${afterGap}`;
    }
    return `${props.start}${gap}${head}${props.prelude}${afterGap.slice(head.length)}`;
  }

  private static withAttributes(tag: string, attributes: string): string {
    const nameLength = '<html'.length;
    return (
      tag.slice(0, nameLength) +
      tag
        .slice(nameLength)
        .replace(attribute, (found: string, attributeName: string) =>
          frameAttribute.test(attributeName) ? '' : found,
        )
        .replace(/\s*\/?>$/u, ` ${attributes}>`)
    );
  }
}
