/** The Markdown and Mermaid variants the stub origin serves, as an agent might write them, with the markup and links the origin must leave inert. */
export class ArtifactDocumentSamples {
  static readonly NOTES_KEY = 'notes';
  static readonly DIAGRAM_KEY = 'diagram';
  static readonly READING_KEY = 'reading';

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

  /** A `document` artifact's source, as an agent might write it: headings, paragraphs, a list, a table wider than a phone and a long line of code. */
  static readonly READING = [
    '# Rollout notes',
    '',
    'The benches page moves to the grouped layout next week. This note says what changes for people on a bench and what stays the same, so nobody is surprised on Monday.',
    '',
    '## What changes',
    '',
    '- Benches are grouped by machine instead of listed by name.',
    '- The status column moves to the left of the session name.',
    '- Idle benches collapse until someone expands them.',
    '',
    '## Timeline',
    '',
    '| Week | Milestone | Owner | Notes |',
    '| ---- | --------- | ----- | ----- |',
    '| 1 | grouped_layout_behind_a_flag_for_the_dash_team_only_before_everyone | Juniper | Flag is on for the Dash team only, so expect small differences in spacing |',
    '| 2 | Flag on for everyone | Kestrel | Watch the error rate on the benches endpoint for the first day |',
    '| 3 | Remove the old layout | Plover | Delete the list view and its tests once nobody has asked for it back |',
    '',
    '## Rollback',
    '',
    '```sh',
    'curl --request PUT --header "authorization: Bearer $DASH_TOKEN" --data \'{"enabled":false}\' https://dash.example.com/api/flags/benches-grouped-layout-rollout',
    '```',
    '',
    'Turning the flag off restores the list view at once.',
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
