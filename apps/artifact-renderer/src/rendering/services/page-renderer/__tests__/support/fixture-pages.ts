const viewport =
  '<meta name="viewport" content="width=device-width, initial-scale=1">';

/** HTML pages shaped like the ones agents hand Dash, each doing one thing the renderer must cope with. */
export class FixturePages {
  /** A page that fits any width. */
  static fits(): string {
    return `<!doctype html><html><head>${viewport}</head><body><h1>Login</h1><p>Fits.</p></body></html>`;
  }

  /** A page with a block `pixels` wide, which overflows a viewport narrower than that. */
  static wide(pixels: number): string {
    return `<!doctype html><html><head>${viewport}</head><body style="margin:0"><div style="width:${pixels}px;height:40px;background:#369"></div></body></html>`;
  }

  /** A page whose script throws while it loads. */
  static throwing(): string {
    return `<!doctype html><html><head>${viewport}</head><body><p>Before</p><script>throw new Error('boom');</script></body></html>`;
  }

  /** A page whose script calls `eval` while it loads. */
  static evaluating(): string {
    return `<!doctype html><html><head>${viewport}</head><body><script>eval('1 + 1');</script></body></html>`;
  }

  /** A page whose script builds a function from a string while it loads. */
  static constructingFunction(): string {
    return `<!doctype html><html><head>${viewport}</head><body><script>new Function('return 1')();</script></body></html>`;
  }

  /** A page that never finishes loading. */
  static hanging(): string {
    return `<!doctype html><html><head>${viewport}</head><body><script>for (;;) {}</script></body></html>`;
  }

  /** A page that loads, then never answers when its width is measured. */
  static stallingWhenMeasured(): string {
    return `<!doctype html><html><head>${viewport}</head><body><script>Object.defineProperty(document.documentElement, 'scrollWidth', { get() { for (;;) {} } });</script></body></html>`;
  }

  /** A page that asks `url` for an image, a script, a stylesheet, a fetch and a form post, and carries on whatever happens. */
  static fetching(url: string): string {
    return `<!doctype html><html><head>${viewport}<link rel="stylesheet" href="${url}/style.css"><script src="${url}/script.js"></script></head><body><img src="${url}/image.png" alt=""><script>fetch('${url}/fetch').catch(() => undefined);navigator.sendBeacon('${url}/beacon', 'x');new WebSocket('ws://${new URL(url).host}/socket').addEventListener('error', () => undefined);</script></body></html>`;
  }
}
