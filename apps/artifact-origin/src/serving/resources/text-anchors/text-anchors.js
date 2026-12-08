function dashArtifactTextAnchors(config) {
  const source = 'dash-artifact';
  const maxQuote = 2000;
  const maxContext = 200;
  const maxPins = 100;
  const maxCandidates = 1000;
  const minContextMatch = 8;
  const shortQuoteLength = 12;
  const settleMs = 120;
  const focusMs = 2500;
  const badgeRadius = 11;
  const root = document.documentElement;
  const scheduleFrame =
    typeof window.requestAnimationFrame === 'function'
      ? (callback) => window.requestAnimationFrame(callback)
      : (callback) => setTimeout(callback, 0);
  let selectionTimer = null;
  let resolveTimer = null;
  let focusTimer = null;
  let postedSelection = null;
  let postedResolution = null;
  let requested = [];
  let pins = [];
  let activeNumber = null;
  let pickerOn = false;
  let frameQueued = false;
  let overlay = null;

  function post(message) {
    window.parent.postMessage({ source, nonce: config.nonce, ...message }, '*');
  }

  function readingRoot() {
    return document.querySelector('main');
  }

  function isSpace(character) {
    return /\s/u.test(character);
  }

  function textMapOf(container) {
    const characters = [];
    const points = [];
    let spaced = true;
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    for (
      let node = walker.nextNode();
      node !== null;
      node = walker.nextNode()
    ) {
      const parent = node.parentElement;
      if (parent !== null && parent.closest('script, style') === null) {
        for (let offset = 0; offset < node.data.length; offset += 1) {
          const space = isSpace(node.data[offset]);
          if (!space || !spaced) {
            characters.push(space ? ' ' : node.data[offset]);
            points.push({ node, offset });
          }
          spaced = space;
        }
      }
    }
    return { text: characters.join(''), points };
  }

  function firstIndexWhere(points, test) {
    let low = 0;
    let high = points.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (test(points[middle])) {
        high = middle;
      } else {
        low = middle + 1;
      }
    }
    return low;
  }

  function indicesOf(props) {
    const { map, range } = props;
    const start = firstIndexWhere(
      map.points,
      (point) => range.comparePoint(point.node, point.offset) >= 0,
    );
    let end = firstIndexWhere(
      map.points,
      (point) => range.comparePoint(point.node, point.offset) > 0,
    );
    const last = map.points[end - 1];
    if (
      end > start &&
      last.node === range.endContainer &&
      last.offset === range.endOffset
    ) {
      end -= 1;
    }
    return trimmed({ text: map.text, start, end });
  }

  function trimmed(props) {
    const { text } = props;
    let { start, end } = props;
    while (start < end && text[start] === ' ') {
      start += 1;
    }
    if (end - start > maxQuote) {
      end = start + maxQuote;
      if (isHighSurrogate(text.charCodeAt(end - 1))) {
        end -= 1;
      }
    }
    while (end > start && text[end - 1] === ' ') {
      end -= 1;
    }
    return end > start ? { start, end } : null;
  }

  function isHighSurrogate(code) {
    return code >= 0xd800 && code <= 0xdbff;
  }

  function isLowSurrogate(code) {
    return code >= 0xdc00 && code <= 0xdfff;
  }

  /** Up to `maxContext` UTF-16 code units before `start`, never opening on half of a surrogate pair. */
  function contextBefore(props) {
    const { text, start } = props;
    let from = Math.max(0, start - maxContext);
    if (from < start && isLowSurrogate(text.charCodeAt(from))) {
      from += 1;
    }
    return text.slice(from, start);
  }

  /** Up to `maxContext` UTF-16 code units from `end`, never closing on half of a surrogate pair. */
  function contextAfter(props) {
    const { text, end } = props;
    let to = Math.min(text.length, end + maxContext);
    if (to > end && isHighSurrogate(text.charCodeAt(to - 1))) {
      to -= 1;
    }
    return text.slice(end, to);
  }

  function linesAt(point) {
    const block =
      point.node.parentElement === null
        ? null
        : point.node.parentElement.closest('[data-source-lines]');
    const found =
      block === null
        ? null
        : /^(\d+)-(\d+)$/u.exec(block.getAttribute('data-source-lines'));
    return found === null ? null : [Number(found[1]), Number(found[2])];
  }

  function anchorOf(props) {
    const { map, start, end } = props;
    const first = linesAt(map.points[start]);
    const last = linesAt(map.points[end - 1]);
    if (first === null || last === null) {
      return null;
    }
    return {
      quote: map.text.slice(start, end),
      prefix: contextBefore({ text: map.text, start }),
      suffix: contextAfter({ text: map.text, end }),
      sourceLines: {
        start: Math.min(first[0], last[0]),
        end: Math.max(first[1], last[1]),
      },
    };
  }

  function selectedRange(container) {
    const selection = window.getSelection();
    if (
      selection === null ||
      selection.rangeCount === 0 ||
      selection.isCollapsed
    ) {
      return null;
    }
    const range = selection.getRangeAt(0);
    if (!range.intersectsNode(container)) {
      return null;
    }
    const bounds = document.createRange();
    bounds.selectNodeContents(container);
    const clamped = range.cloneRange();
    if (clamped.compareBoundaryPoints(Range.START_TO_START, bounds) < 0) {
      clamped.setStart(bounds.startContainer, bounds.startOffset);
    }
    if (clamped.compareBoundaryPoints(Range.END_TO_END, bounds) > 0) {
      clamped.setEnd(bounds.endContainer, bounds.endOffset);
    }
    return clamped;
  }

  function boxOf(range) {
    const rect =
      typeof range.getBoundingClientRect === 'function'
        ? range.getBoundingClientRect()
        : null;
    const box =
      rect === null
        ? { x: 0, y: 0, width: 0, height: 0 }
        : { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
    return Object.fromEntries(
      Object.entries(box).map(([name, value]) => [
        name,
        Number.isFinite(value) ? value : 0,
      ]),
    );
  }

  function selectionMessage() {
    const container = readingRoot();
    const range = container === null ? null : selectedRange(container);
    if (range === null) {
      return null;
    }
    const map = textMapOf(container);
    const indices = indicesOf({ map, range });
    const textAnchor = indices === null ? null : anchorOf({ map, ...indices });
    return textAnchor === null
      ? null
      : { type: 'text-selected', textAnchor, box: boxOf(range) };
  }

  function reportSelection() {
    selectionTimer = null;
    const message = selectionMessage();
    const key = message === null ? null : JSON.stringify(message.textAnchor);
    if (key === postedSelection) {
      return;
    }
    postedSelection = key;
    post(message === null ? { type: 'text-selection-cleared' } : message);
  }

  function queueSelection() {
    if (selectionTimer !== null) {
      clearTimeout(selectionTimer);
    }
    selectionTimer = setTimeout(reportSelection, settleMs);
  }

  function sharedEnd(left, right) {
    let length = 0;
    while (
      length < left.length &&
      length < right.length &&
      left[left.length - 1 - length] === right[right.length - 1 - length]
    ) {
      length += 1;
    }
    return length;
  }

  function sharedStart(left, right) {
    let length = 0;
    while (
      length < left.length &&
      length < right.length &&
      left[length] === right[length]
    ) {
      length += 1;
    }
    return length;
  }

  function occurrencesOf(props) {
    const found = [];
    for (
      let at = props.text.indexOf(props.quote);
      at !== -1 && found.length <= maxCandidates;
      at = props.text.indexOf(props.quote, at + 1)
    ) {
      found.push(at);
    }
    return found;
  }

  function contextScore(props) {
    const { text, at, anchor } = props;
    const stop = at + anchor.quote.length;
    return (
      sharedEnd(text.slice(Math.max(0, at - maxContext), at), anchor.prefix) +
      sharedStart(text.slice(stop, stop + maxContext), anchor.suffix)
    );
  }

  /** Where `anchor`'s quote now sits: its only occurrence (a short quote also needs matching context), or the one occurrence its prefix and suffix single out. Nothing else is a match. */
  function placeOf(props) {
    const { text, anchor } = props;
    const found = occurrencesOf({ text, quote: anchor.quote });
    if (found.length === 0 || found.length > maxCandidates) {
      return null;
    }
    const needed = Math.max(
      1,
      Math.min(minContextMatch, anchor.prefix.length + anchor.suffix.length),
    );
    if (found.length === 1) {
      return anchor.quote.length >= shortQuoteLength ||
        contextScore({ text, at: found[0], anchor }) >= needed
        ? found[0]
        : null;
    }
    const scored = found
      .map((at) => ({ at, score: contextScore({ text, at, anchor }) }))
      .sort((left, right) => right.score - left.score);
    return scored[0].score >= needed && scored[0].score > scored[1].score
      ? scored[0].at
      : null;
  }

  function isTextAnchor(value) {
    return (
      value !== null &&
      typeof value === 'object' &&
      typeof value.quote === 'string' &&
      value.quote.length > 0 &&
      value.quote.length <= maxQuote &&
      typeof value.prefix === 'string' &&
      value.prefix.length <= maxContext &&
      typeof value.suffix === 'string' &&
      value.suffix.length <= maxContext
    );
  }

  function isPin(value) {
    return (
      value !== null &&
      typeof value === 'object' &&
      Number.isInteger(value.number) &&
      isTextAnchor(value.textAnchor)
    );
  }

  function ensureOverlay() {
    if (overlay !== null) {
      return overlay;
    }
    overlay = document.createElement('dash-text-overlay');
    const shadow = overlay.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = [
      ':host{all:initial}',
      '.mark{position:fixed;box-sizing:border-box;border-bottom:2px solid var(--warn,#a14c06);background:color-mix(in srgb,var(--warn,#a14c06) 24%,transparent);pointer-events:none}',
      '.mark[data-active]{background:color-mix(in srgb,var(--warn,#a14c06) 45%,transparent);outline:2px solid var(--focus-ring,#151413)}',
      `.pin{position:fixed;display:none;box-sizing:border-box;min-width:${badgeRadius * 2}px;height:${badgeRadius * 2}px;padding:0 4px;border:0;border-radius:${badgeRadius}px;background:var(--focus-ring,#151413);color:var(--bg,#fff);font:600 12px/${badgeRadius * 2}px system-ui,sans-serif;text-align:center;cursor:pointer;pointer-events:auto;transform:translate(-50%,-50%)}`,
      '.pin::after{content:"";position:absolute;inset:-11px}',
      ':host([data-picking]) .pin{pointer-events:none}',
    ].join('');
    shadow.append(style);
    const fixed = {
      position: 'fixed',
      inset: '0',
      width: '100vw',
      height: '100vh',
      margin: '0',
      padding: '0',
      border: '0',
      overflow: 'hidden',
      'pointer-events': 'none',
      'z-index': '2147483646',
      display: 'block',
      visibility: 'visible',
      opacity: '1',
      transform: 'none',
    };
    for (const [name, value] of Object.entries(fixed)) {
      overlay.style.setProperty(name, value, 'important');
    }
    root.appendChild(overlay);
    return overlay;
  }

  function clamp(value, low, high) {
    return Math.min(Math.max(value, low), Math.max(low, high));
  }

  function viewportWidth() {
    return root.clientWidth || window.innerWidth;
  }

  function rectsOf(range) {
    return typeof range.getClientRects === 'function'
      ? Array.from(range.getClientRects()).filter(
          (rect) => rect.width > 0 && rect.height > 0,
        )
      : [];
  }

  function fitMarks(pin, count) {
    const shadow = ensureOverlay().shadowRoot;
    while (pin.marks.length < count) {
      const mark = document.createElement('div');
      mark.className = 'mark';
      shadow.append(mark);
      pin.marks.push(mark);
    }
    while (pin.marks.length > count) {
      pin.marks.pop().remove();
    }
  }

  function badgeSpot(props) {
    const diameter = badgeRadius * 2;
    const right = viewportWidth() - badgeRadius;
    const x = clamp(props.x, badgeRadius, right);
    const step = x + diameter > right ? -diameter : diameter;
    for (let n = 0; n <= props.taken.length; n += 1) {
      const spot = { x: x + n * step, y: props.y };
      const clear = props.taken.every(
        (other) =>
          Math.abs(other.x - spot.x) >= diameter ||
          Math.abs(other.y - spot.y) >= diameter,
      );
      if (clear) {
        return spot;
      }
    }
    return { x, y: props.y };
  }

  function layout() {
    frameQueued = false;
    if (overlay === null) {
      return;
    }
    const taken = [];
    for (const pin of pins) {
      const rects = rectsOf(pin.range);
      fitMarks(pin, rects.length);
      rects.forEach((rect, index) => {
        const mark = pin.marks[index];
        mark.style.left = `${rect.left}px`;
        mark.style.top = `${rect.top}px`;
        mark.style.width = `${rect.width}px`;
        mark.style.height = `${rect.height}px`;
        mark.toggleAttribute('data-active', pin.number === activeNumber);
      });
      const last = rects[rects.length - 1];
      const height = window.innerHeight;
      const inView = rects.some((rect) => rect.bottom > 0 && rect.top < height);
      pin.marks.forEach((mark) => {
        mark.style.display = inView ? '' : 'none';
      });
      if (last === undefined || !inView) {
        pin.button.style.display = 'none';
      } else {
        pin.button.style.display = 'block';
        const spot = badgeSpot({
          x: last.right,
          y: clamp(last.top, badgeRadius, height - badgeRadius),
          taken,
        });
        taken.push(spot);
        pin.button.style.left = `${spot.x}px`;
        pin.button.style.top = `${spot.y}px`;
      }
    }
  }

  function queueLayout() {
    if (!frameQueued && overlay !== null && pins.length > 0) {
      frameQueued = true;
      scheduleFrame(layout);
    }
  }

  function rangeAt(props) {
    const first = props.map.points[props.start];
    const last = props.map.points[props.end - 1];
    const range = document.createRange();
    range.setStart(first.node, first.offset);
    range.setEnd(last.node, last.offset + 1);
    return range;
  }

  function clearPins() {
    for (const pin of pins) {
      pin.button.remove();
      for (const mark of pin.marks) {
        mark.remove();
      }
    }
    pins = [];
  }

  function setPins(list) {
    requested = list;
    clearPins();
    const container = readingRoot();
    const map =
      container === null ? { text: '', points: [] } : textMapOf(container);
    const attached = [];
    const detached = [];
    const shadow = ensureOverlay().shadowRoot;
    for (const { number, textAnchor } of list) {
      const at = placeOf({ text: map.text, anchor: textAnchor });
      if (at === null) {
        detached.push(number);
      } else {
        const button = document.createElement('button');
        button.className = 'pin';
        button.type = 'button';
        button.textContent = String(number);
        shadow.append(button);
        pins.push({
          number,
          button,
          marks: [],
          range: rangeAt({
            map,
            start: at,
            end: at + textAnchor.quote.length,
          }),
        });
        attached.push(number);
      }
    }
    layout();
    const resolution = JSON.stringify({ attached, detached });
    if (resolution !== postedResolution) {
      postedResolution = resolution;
      post({ type: 'text-pins-resolved', attached, detached });
    }
  }

  function focusPin(number) {
    const pin = pins.find((candidate) => candidate.number === number);
    if (pin === undefined) {
      return;
    }
    const target = pin.range.startContainer.parentElement;
    if (target !== null && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
    activeNumber = number;
    if (focusTimer !== null) {
      clearTimeout(focusTimer);
    }
    focusTimer = setTimeout(() => {
      activeNumber = null;
      queueLayout();
    }, focusMs);
    layout();
  }

  function clearSelection() {
    const selection = window.getSelection();
    if (selection !== null) {
      selection.removeAllRanges();
    }
    postedSelection = null;
  }

  function setPicking(on) {
    pickerOn = on;
    if (overlay !== null) {
      overlay.toggleAttribute('data-picking', on);
    }
  }

  function queueResolve() {
    if (requested.length === 0) {
      return;
    }
    if (resolveTimer !== null) {
      clearTimeout(resolveTimer);
    }
    resolveTimer = setTimeout(() => {
      resolveTimer = null;
      setPins(requested);
    }, settleMs);
  }

  window.addEventListener('message', (event) => {
    const message = event.data;
    if (
      event.source !== window.parent ||
      message === null ||
      typeof message !== 'object'
    ) {
      return;
    }
    if (message.type === 'text-pins' && Array.isArray(message.pins)) {
      setPins(message.pins.slice(0, maxPins).filter(isPin));
    } else if (message.type === 'focus' && Number.isInteger(message.number)) {
      focusPin(message.number);
    } else if (message.type === 'clear-selection') {
      clearSelection();
    } else if (message.type === 'picker' && typeof message.on === 'boolean') {
      setPicking(message.on);
    }
  });

  window.addEventListener(
    'click',
    (event) => {
      const pin = pins.find(({ button }) =>
        event.composedPath().includes(button),
      );
      if (pin !== undefined && !pickerOn) {
        event.preventDefault();
        event.stopImmediatePropagation();
        post({ type: 'pin', number: pin.number });
      }
    },
    true,
  );

  document.addEventListener('selectionchange', queueSelection);
  window.addEventListener('scroll', queueLayout, true);
  window.addEventListener('resize', queueLayout);
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(queueLayout).observe(root);
  }
  const container = readingRoot();
  if (container !== null && typeof MutationObserver === 'function') {
    new MutationObserver(() => {
      queueResolve();
      queueLayout();
    }).observe(container, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  }
}
