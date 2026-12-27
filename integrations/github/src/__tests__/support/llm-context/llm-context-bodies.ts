/** Issue bodies and Project READMEs with an LLM Context block, as flight-rules writes them. */
export class LlmContextBodies {
  static context(yaml: string): string {
    return [
      '## Problem Statement',
      '',
      'Something is wrong.',
      '',
      '<details>',
      '<summary>LLM Context</summary>',
      '<!-- flight-rules:metadata -->',
      '',
      '```yaml',
      yaml,
      '```',
      '',
      '</details>',
      '',
    ].join('\n');
  }

  static marked(value: string): string {
    return LlmContextBodies.context(`repository: acme/app\nsandbox: ${value}`);
  }
}
