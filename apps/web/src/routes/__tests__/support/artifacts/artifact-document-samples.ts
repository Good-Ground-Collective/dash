/** The Markdown and Mermaid variants the stub origin serves, as an agent might write them, with the markup and links the origin must leave inert. */
export class ArtifactDocumentSamples {
  static readonly NOTES_KEY = 'notes';
  static readonly DIAGRAM_KEY = 'diagram';

  static readonly NOTES = [
    '# Quarterly plan',
    '',
    'Read the [docs](https://example.com/docs) and run `pnpm test`.',
    '',
    '<script>window.owned = true</script>',
    '',
    '<img src=x onerror="window.owned = true">',
    '',
    '[bad link](javascript:window.owned=true)',
    '',
    '## Risks',
    '',
    '- [ ] Pick a date',
    '- [x] Book the room',
    '',
    '| Area | Owner | Notes |',
    '| ---- | ----- | ----- |',
    '| Platform with a long cell | Someone with a long name | A note that is long enough to push the table wider than a phone |',
    '',
    '```ts',
    'const aVeryLongLineOfCodeThatCannotWrapAndMustScrollInsideItsOwnBlock = compute(argumentOne, argumentTwo, argumentThree);',
    '```',
    '',
    '## Flow',
    '',
    '```mermaid',
    'flowchart LR',
    '  Draft --> Review --> Approve --> Publish --> Announce --> Measure --> Learn --> Plan',
    '```',
    '',
    '## Risks',
    '',
    'Again.',
    '',
  ].join('\n');

  static readonly DIAGRAM = [
    'sequenceDiagram',
    '  participant Agent',
    '  participant Dash',
    '  Agent->>Dash: Propose a choice',
    '  Dash-->>Agent: Nothing is sent until a person sends it',
    '',
  ].join('\n');
}
