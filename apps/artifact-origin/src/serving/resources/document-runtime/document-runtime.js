function dashArtifactDocument() {
  const root = document.documentElement;
  const colorTokens = {
    background: '--bg',
    mainBkg: '--surface',
    primaryColor: '--surface',
    primaryTextColor: '--ink',
    primaryBorderColor: '--line',
    secondaryColor: '--faint',
    secondaryTextColor: '--ink',
    secondaryBorderColor: '--line',
    tertiaryColor: '--bg',
    tertiaryTextColor: '--ink',
    tertiaryBorderColor: '--line',
    nodeBorder: '--line',
    lineColor: '--ink-muted',
    textColor: '--ink',
    titleColor: '--ink',
    edgeLabelBackground: '--bg',
    clusterBkg: '--faint',
    clusterBorder: '--line',
    noteBkgColor: '--mark',
    noteTextColor: '--ink',
    noteBorderColor: '--line',
    actorBkg: '--surface',
    actorBorder: '--line',
    actorTextColor: '--ink',
    actorLineColor: '--ink-muted',
    signalColor: '--ink',
    signalTextColor: '--ink',
    labelBoxBkgColor: '--surface',
    labelBoxBorderColor: '--line',
    labelTextColor: '--ink',
    loopTextColor: '--ink',
    activationBkgColor: '--faint',
    activationBorderColor: '--line',
    sequenceNumberColor: '--surface',
    errorBkgColor: '--bad-surface',
    errorTextColor: '--bad',
  };
  const diagrams = [];
  let drawing = Promise.resolve();

  function resolved(property, token) {
    const probe = document.createElement('span');
    probe.style.setProperty(property, 'var(' + token + ')');
    root.appendChild(probe);
    const value = getComputedStyle(probe).getPropertyValue(property);
    probe.remove();
    return value;
  }

  function themeVariables() {
    const variables = {
      darkMode: root.getAttribute('data-mode') === 'dark',
      fontFamily: resolved('font-family', '--font-body'),
    };
    for (const [name, token] of Object.entries(colorTokens)) {
      const color = resolved('color', token);
      if (color !== '') {
        variables[name] = color;
      }
    }
    return variables;
  }

  function fit(canvas) {
    const svg = canvas.querySelector('svg');
    const box = svg && svg.viewBox && svg.viewBox.baseVal;
    if (svg && box && box.width > 0) {
      svg.style.maxWidth = 'none';
      svg.style.width = box.width + 'px';
      svg.style.height = 'auto';
    }
  }

  function showFailure(diagram, error) {
    const message = document.createElement('p');
    message.className = 'dash-diagram-error';
    message.textContent =
      'This diagram could not be drawn: ' +
      String(error && error.message ? error.message : error);
    const source = document.createElement('pre');
    source.textContent = diagram.source;
    diagram.canvas.replaceChildren(message, source);
  }

  async function drawAll() {
    const library = window.mermaid;
    if (!library || typeof library.render !== 'function') {
      return;
    }
    library.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      themeVariables: themeVariables(),
    });
    for (const [position, diagram] of diagrams.entries()) {
      // A capital D keeps the id out of reach of a heading's lowercase id; Mermaid deletes any element holding the render id.
      const id = 'dashDiagram' + position;
      try {
        const result = await library.render(id, diagram.source);
        diagram.canvas.innerHTML = result.svg;
        fit(diagram.canvas);
      } catch (error) {
        const leftover = document.getElementById('d' + id);
        if (leftover) {
          leftover.remove();
        }
        showFailure(diagram, error);
      }
    }
  }

  function draw() {
    drawing = drawing.then(drawAll, drawAll);
  }

  function collectDiagrams() {
    for (const block of document.querySelectorAll('pre.mermaid')) {
      const canvas = document.createElement('div');
      canvas.className = 'dash-diagram-canvas';
      diagrams.push({ canvas, source: block.textContent });
      block.replaceWith(canvas);
    }
  }

  document.addEventListener('click', (event) => {
    const link =
      event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (link && !String(link.getAttribute('href')).startsWith('#')) {
      event.preventDefault();
    }
  });

  collectDiagrams();
  if (diagrams.length > 0) {
    draw();
    new MutationObserver(draw).observe(root, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-mode'],
    });
  }
}
