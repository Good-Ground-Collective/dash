/** The rules that decide where a saved quote now sits in a document's text. Returns them, with the context length they compare, for the text anchors script, and has no use of the page, so a test can run it alone. */
function dashArtifactTextMatching() {
  const maxContext = 200;
  const maxCandidates = 1000;
  const minContextMatch = 8;
  const shortQuoteLength = 12;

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

  return {
    maxContext,
    sharedStart,
    sharedEnd,
    occurrencesOf,
    contextScore,
    placeOf,
  };
}
