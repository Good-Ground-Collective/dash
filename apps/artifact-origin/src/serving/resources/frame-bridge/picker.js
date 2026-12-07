function dashArtifactPicker(config) {
  const source = 'dash-artifact';
  const maxSelector = 1000;
  const maxSnippet = 500;
  const maxPins = 100;
  const tapSlop = 10;
  const pinRadius = 11;
  const root = document.documentElement;
  const scheduleFrame =
    typeof window.requestAnimationFrame === 'function'
      ? (callback) => window.requestAnimationFrame(callback)
      : (callback) => setTimeout(callback, 0);
  const pickerEvents = [
    'pointermove',
    'pointerdown',
    'pointerup',
    'pointercancel',
    'click',
    'keydown',
  ];
  let pickerOn = false;
  let pins = [];
  let hovered = null;
  let touch = null;
  let touchEnded = false;
  let frameQueued = false;
  let overlay = null;

  function post(message) {
    window.parent.postMessage({ source, nonce: config.nonce, ...message }, '*');
  }

  function textOf(element) {
    return (element.textContent || '').replace(/\s+/gu, ' ').trim();
  }

  function snippetOf(element) {
    let snippet = textOf(element).slice(0, maxSnippet);
    const last = snippet.charCodeAt(snippet.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) {
      snippet = snippet.slice(0, -1);
    }
    return snippet;
  }

  function quote(value) {
    return `"${value.replace(/["\\]/gu, '\\$&').replace(/\n/gu, '\\a ')}"`;
  }

  function isUnique(selector, element) {
    try {
      const found = document.querySelectorAll(selector);
      return found.length === 1 && found[0] === element;
    } catch {
      return false;
    }
  }

  function idSelector(element) {
    if (element.id === '') {
      return null;
    }
    const selector = /^[A-Za-z_][\w-]*$/u.test(element.id)
      ? `#${element.id}`
      : `[id=${quote(element.id)}]`;
    return isUnique(selector, element) ? selector : null;
  }

  function dataSelector(element) {
    for (const attribute of Array.from(element.attributes)) {
      if (
        /^data-[\w-]+$/u.test(attribute.name) &&
        attribute.value.length <= 200
      ) {
        const selector = `${element.localName}[${attribute.name}=${quote(attribute.value)}]`;
        if (isUnique(selector, element)) {
          return selector;
        }
      }
    }
    return null;
  }

  function segmentOf(element) {
    let position = 1;
    for (
      let sibling = element.previousElementSibling;
      sibling !== null;
      sibling = sibling.previousElementSibling
    ) {
      if (sibling.localName === element.localName) {
        position += 1;
      }
    }
    return `${element.localName}:nth-of-type(${position})`;
  }

  function pathSelector(element) {
    const segments = [];
    let node = element;
    while (node !== null && node !== root) {
      const anchored = node === element ? null : idSelector(node);
      if (anchored !== null) {
        segments.unshift(anchored);
        break;
      }
      if (node === document.body) {
        segments.unshift('body');
        break;
      }
      segments.unshift(segmentOf(node));
      node = node.parentElement;
    }
    while (segments.length > 1 && segments.join(' > ').length > maxSelector) {
      segments.shift();
    }
    return segments.join(' > ');
  }

  function selectorOf(element) {
    if (element === root) {
      return 'html';
    }
    if (element === document.body) {
      return 'body';
    }
    const short = [idSelector(element), dataSelector(element)].find(
      (candidate) => candidate !== null && candidate.length <= maxSelector,
    );
    return short === undefined ? pathSelector(element) : short;
  }

  function boxOf(element) {
    const rect = element.getBoundingClientRect();
    return {
      x: rect.left + window.scrollX,
      y: rect.top + window.scrollY,
      width: rect.width,
      height: rect.height,
    };
  }

  function anchorOf(element) {
    return {
      selector: selectorOf(element),
      textSnippet: snippetOf(element),
      box: boxOf(element),
      viewportWidth: window.innerWidth,
    };
  }

  function textMatches(element, snippet) {
    const text = textOf(element);
    return (
      text === snippet ||
      // A cut that would split a surrogate pair leaves one character fewer.
      (snippet.length >= maxSnippet - 1 && text.includes(snippet))
    );
  }

  function distanceTo(element, box) {
    if (
      box === null ||
      typeof box !== 'object' ||
      !Number.isFinite(box.x) ||
      !Number.isFinite(box.y)
    ) {
      return 0;
    }
    const at = boxOf(element);
    return Math.hypot(at.x - box.x, at.y - box.y);
  }

  function nearestTo(elements, box) {
    let nearest = null;
    let nearestDistance = Infinity;
    for (const element of elements) {
      const distance = distanceTo(element, box);
      if (distance < nearestDistance) {
        nearest = element;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  // A path cut to fit 1000 characters can match more than one element, so of those whose text still matches, take the one nearest where the anchor was picked.
  function findBySelector(anchor) {
    let found;
    try {
      found = Array.from(document.querySelectorAll(anchor.selector));
    } catch {
      return null;
    }
    return nearestTo(
      found.filter(
        (element) =>
          element !== overlay && textMatches(element, anchor.textSnippet),
      ),
      anchor.box,
    );
  }

  // Of the innermost elements whose text is the snippet, such as two "Save" buttons, take the one nearest where the anchor was picked.
  function findByText(anchor) {
    const snippet = anchor.textSnippet;
    if (snippet === '') {
      return null;
    }
    const candidates = Array.from(document.querySelectorAll('body *')).filter(
      (element) =>
        element !== overlay &&
        element.localName !== 'script' &&
        element.localName !== 'style' &&
        (element.textContent || '').length >= snippet.length &&
        textOf(element) === snippet,
    );
    return nearestTo(
      candidates.filter(
        (candidate) =>
          !candidates.some(
            (other) => other !== candidate && candidate.contains(other),
          ),
      ),
      anchor.box,
    );
  }

  function resolve(anchor) {
    return findBySelector(anchor) || findByText(anchor);
  }

  function isAnchor(value) {
    return (
      value !== null &&
      typeof value === 'object' &&
      typeof value.selector === 'string' &&
      value.selector.length <= maxSelector &&
      typeof value.textSnippet === 'string' &&
      value.textSnippet.length <= maxSnippet
    );
  }

  function isPin(value) {
    return (
      value !== null &&
      typeof value === 'object' &&
      Number.isInteger(value.number) &&
      isAnchor(value.anchor)
    );
  }

  function ensureOverlay() {
    if (overlay !== null) {
      return overlay;
    }
    overlay = document.createElement('dash-frame-overlay');
    const shadow = overlay.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = [
      ':host{all:initial}',
      '.outline{position:fixed;box-sizing:border-box;display:none;outline:2px solid var(--focus-ring,#151413);outline-offset:-2px;pointer-events:none}',
      `.pin{position:fixed;display:none;box-sizing:border-box;min-width:${pinRadius * 2}px;height:${pinRadius * 2}px;padding:0 4px;border:0;border-radius:${pinRadius}px;background:var(--focus-ring,#151413);color:var(--bg,#fff);font:600 12px/${pinRadius * 2}px system-ui,sans-serif;text-align:center;cursor:pointer;pointer-events:auto;transform:translate(-50%,-50%)}`,
    ].join('');
    const outline = document.createElement('div');
    outline.className = 'outline';
    shadow.append(style, outline);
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
      'z-index': '2147483647',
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

  function outlineElement() {
    return ensureOverlay().shadowRoot.querySelector('.outline');
  }

  function viewportWidth() {
    return root.clientWidth || window.innerWidth;
  }

  function clamp(value, low, high) {
    return Math.min(Math.max(value, low), Math.max(low, high));
  }

  function isShown(element) {
    return (
      element.isConnected &&
      element.getClientRects().length > 0 &&
      window.getComputedStyle(element).visibility === 'visible'
    );
  }

  function layout() {
    frameQueued = false;
    if (overlay === null) {
      return;
    }
    const outline = outlineElement();
    if (hovered !== null && isShown(hovered)) {
      const rect = hovered.getBoundingClientRect();
      outline.style.display = 'block';
      outline.style.left = `${rect.left}px`;
      outline.style.top = `${rect.top}px`;
      outline.style.width = `${rect.width}px`;
      outline.style.height = `${rect.height}px`;
    } else {
      outline.style.display = 'none';
    }
    for (const pin of pins) {
      const visible = isShown(pin.element) ? visibleRect(pin.element) : null;
      if (visible === null) {
        pin.button.style.display = 'none';
      } else {
        const rect = pin.element.getBoundingClientRect();
        pin.button.style.display = 'block';
        pin.button.style.left = `${clamp(clamp(rect.left + rect.width, visible.left, visible.right), pinRadius, viewportWidth() - pinRadius)}px`;
        pin.button.style.top = `${Math.max(clamp(rect.top, visible.top, visible.bottom), pinRadius)}px`;
      }
    }
  }

  // The part of the element left after the viewport and every ancestor that clips its overflow, or null when nothing of it can be seen.
  function visibleRect(element) {
    const rect = element.getBoundingClientRect();
    let visible = {
      left: Math.max(rect.left, 0),
      top: Math.max(rect.top, 0),
      right: Math.min(rect.left + rect.width, viewportWidth()),
      bottom: Math.min(rect.top + rect.height, window.innerHeight),
    };
    for (
      let ancestor = element.parentElement;
      ancestor !== null && ancestor !== document.body && ancestor !== root;
      ancestor = ancestor.parentElement
    ) {
      const style = window.getComputedStyle(ancestor);
      const clipsX = style.overflowX !== 'visible';
      const clipsY = style.overflowY !== 'visible';
      if (clipsX || clipsY) {
        const clip = ancestor.getBoundingClientRect();
        visible = {
          left: clipsX ? Math.max(visible.left, clip.left) : visible.left,
          top: clipsY ? Math.max(visible.top, clip.top) : visible.top,
          right: clipsX
            ? Math.min(visible.right, clip.left + clip.width)
            : visible.right,
          bottom: clipsY
            ? Math.min(visible.bottom, clip.top + clip.height)
            : visible.bottom,
        };
      }
    }
    return visible.right >= visible.left && visible.bottom >= visible.top
      ? visible
      : null;
  }

  function queueLayout() {
    if (!frameQueued && overlay !== null) {
      frameQueued = true;
      scheduleFrame(layout);
    }
  }

  function hover(element) {
    hovered = element;
    queueLayout();
  }

  function isOverlay(target) {
    return overlay !== null && target === overlay;
  }

  function select(element) {
    post({ type: 'picked', anchor: anchorOf(element) });
  }

  function onPointerMove(event) {
    if (isOverlay(event.target)) {
      return;
    }
    if (event.pointerType === 'touch') {
      if (
        touch !== null &&
        Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > tapSlop
      ) {
        touch = null;
        hover(null);
      }
      return;
    }
    hover(event.target);
  }

  function onPointerDown(event) {
    touchEnded = false;
    if (event.pointerType === 'touch' && !isOverlay(event.target)) {
      touch = { x: event.clientX, y: event.clientY, element: event.target };
      hover(event.target);
    }
  }

  // A touch that ends, as a tap or a drag, decides the pick itself, so the click the browser may send after it is only swallowed.
  function onPointerUp(event) {
    if (event.pointerType !== 'touch') {
      return;
    }
    touchEnded = true;
    if (touch !== null) {
      const { element } = touch;
      touch = null;
      select(element);
    }
  }

  function onPointerCancel() {
    touch = null;
    hover(null);
  }

  function onClick(event) {
    if (isOverlay(event.target)) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (touchEnded) {
      touchEnded = false;
      return;
    }
    select(event.target);
  }

  function onKeyDown(event) {
    if (event.key === 'Escape') {
      post({ type: 'key', key: 'Escape' });
      setPicker(false);
    }
  }

  const pickerHandlers = {
    pointermove: onPointerMove,
    pointerdown: onPointerDown,
    pointerup: onPointerUp,
    pointercancel: onPointerCancel,
    click: onClick,
    keydown: onKeyDown,
  };

  function setPicker(on) {
    if (on === pickerOn) {
      return;
    }
    pickerOn = on;
    if (on) {
      ensureOverlay();
    } else {
      touch = null;
      touchEnded = false;
      hover(null);
    }
  }

  function setPins(requested) {
    const overlayRoot = ensureOverlay().shadowRoot;
    for (const pin of pins) {
      pin.button.remove();
    }
    pins = [];
    const attached = [];
    const detached = [];
    for (const { number, anchor } of requested) {
      const element = resolve(anchor);
      if (element === null) {
        detached.push(number);
      } else {
        const button = document.createElement('button');
        button.className = 'pin';
        button.type = 'button';
        button.textContent = String(number);
        overlayRoot.append(button);
        pins.push({ number, element, button });
        attached.push(number);
      }
    }
    layout();
    post({ type: 'pins-resolved', attached, detached });
  }

  function focusPin(number) {
    const pin = pins.find((candidate) => candidate.number === number);
    if (pin !== undefined && typeof pin.element.scrollIntoView === 'function') {
      pin.element.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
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
    if (message.type === 'picker' && typeof message.on === 'boolean') {
      setPicker(message.on);
    } else if (message.type === 'pins' && Array.isArray(message.pins)) {
      setPins(message.pins.slice(0, maxPins).filter(isPin));
    } else if (message.type === 'focus' && Number.isInteger(message.number)) {
      focusPin(message.number);
    }
  });

  function pinOf(event) {
    return pins.find(({ button }) => event.composedPath().includes(button));
  }

  // Registered now, before any of the artifact's own scripts run, so these window capture listeners always come first. A pin click is Dash's in either mode and never reaches the page; the rest does nothing while the picker is off.
  window.addEventListener(
    'click',
    (event) => {
      const pin = pinOf(event);
      if (pin !== undefined) {
        event.preventDefault();
        event.stopImmediatePropagation();
        post({ type: 'pin', number: pin.number });
      }
    },
    true,
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (!pickerOn && event.key === 'Escape') {
        post({ type: 'key', key: 'Escape' });
      }
    },
    true,
  );

  for (const type of pickerEvents) {
    const handler = pickerHandlers[type];
    window.addEventListener(
      type,
      (event) => {
        if (pickerOn) {
          handler(event);
        }
      },
      true,
    );
  }

  window.addEventListener('scroll', queueLayout, true);
  window.addEventListener('resize', queueLayout);
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(queueLayout).observe(root);
  }
  // Content can move inside a fixed-height container without resizing the root or scrolling; the overlay's own changes are in its shadow root, out of this observer's sight.
  if (typeof MutationObserver === 'function') {
    new MutationObserver(() => {
      if (pins.length > 0 || hovered !== null) {
        queueLayout();
      }
    }).observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  }
  window.addEventListener('transitionend', queueLayout, true);
  window.addEventListener('animationend', queueLayout, true);
}
