(function () {
function dashArtifactBridge(config) {
  const source = 'dash-artifact';
  const themes = ['disciplined', 'characters'];
  const modes = ['light', 'dark'];
  const root = document.documentElement;
  let lastHeight = -1;
  let lastViewport = window.innerHeight;

  function post(message) {
    window.parent.postMessage({ source, nonce: config.nonce, ...message }, '*');
  }

  function reportHeight() {
    const height = Math.ceil(root.getBoundingClientRect().height);
    const viewportChanged = window.innerHeight !== lastViewport;
    lastViewport = window.innerHeight;
    // A page sized to the viewport (min-height: 100vh) grows with the frame the parent sized to our last report, so growth that arrives with a viewport change is that echo, not new content.
    if (viewportChanged && lastHeight >= 0 && height > lastHeight) {
      return;
    }
    if (height !== lastHeight) {
      lastHeight = height;
      post({ type: 'height', height });
    }
  }

  function applyTheme(message) {
    if (themes.includes(message.theme) && modes.includes(message.mode)) {
      root.setAttribute('data-theme', message.theme);
      root.setAttribute('data-mode', message.mode);
    }
  }

  window.addEventListener('message', (event) => {
    const message = event.data;
    if (
      event.source === window.parent &&
      message !== null &&
      typeof message === 'object' &&
      message.type === 'theme'
    ) {
      applyTheme(message);
    }
  });

  Object.defineProperty(window, 'dash', {
    enumerable: true,
    value: Object.freeze({
      ready() {
        post({ type: 'ready' });
      },
      select(optionLabel) {
        post({ type: 'select', optionLabel: String(optionLabel) });
      },
      comment(text) {
        post({ type: 'comment', text: String(text) });
      },
    }),
  });

  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(reportHeight).observe(root);
  }
  reportHeight();
}

dashArtifactBridge({"nonce":"preview"});
})();
