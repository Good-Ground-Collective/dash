import { describe, expect, it } from 'vitest';

import { yamlFenceScanner } from '#src/bodies/markdown/yaml-fence-scanner.js';

describe('yamlFenceScanner', () => {
  it('returns the content offsets of a yaml fence', () => {
    const markdown = 'a\n```yaml\nsize: epic\nx: 1\n```\nb\n';
    const fence = yamlFenceScanner.find(markdown);

    expect(markdown.slice(fence?.start, fence?.end)).toBe('size: epic\nx: 1\n');
    expect(fence?.empty).toBe(false);
  });

  it('accepts yml and tilde fences and indentation of up to three spaces', () => {
    const markdown = '  ~~~yml\n  size: ticket\n   ~~~\n';
    const fence = yamlFenceScanner.find(markdown);

    expect(markdown.slice(fence?.start, fence?.end)).toBe('  size: ticket\n');
    expect(fence?.indent).toBe('  ');
  });

  it('closes on a fence indented by a space', () => {
    const markdown = '```yaml\nsize: epic\n ```\n';
    const fence = yamlFenceScanner.find(markdown);

    expect(markdown.slice(fence?.start, fence?.end)).toBe('size: epic\n');
  });

  it('does not open on a fence indented by four spaces', () => {
    expect(yamlFenceScanner.find('    ```yaml\n    a: 1\n    ```\n')).toBe(
      undefined,
    );
  });

  it('requires yaml as a whole word and skips other fences', () => {
    expect(yamlFenceScanner.find('```yamlish\na: 1\n```\n')).toBe(undefined);
    expect(yamlFenceScanner.find('```json\n```yaml\n```\n')).toBe(undefined);
  });

  it('skips a yaml fence that never closes', () => {
    expect(yamlFenceScanner.find('```yaml\na: 1\n')).toBe(undefined);
  });

  it.each(['\n', '\r\n'])('reports an empty fence for %j', (eol) => {
    const markdown = `\`\`\`yaml${eol}\`\`\`${eol}`;
    const fence = yamlFenceScanner.find(markdown);

    expect(fence?.empty).toBe(true);
    expect(fence?.start).toBe(`\`\`\`yaml${eol}`.length);
    expect(fence?.end).toBe(fence?.start);
  });

  it('includes the CRLF of the last content line', () => {
    const markdown = '```yaml\r\na: 1\r\n```\r\n';
    const fence = yamlFenceScanner.find(markdown);

    expect(markdown.slice(fence?.start, fence?.end)).toBe('a: 1\r\n');
  });

  it('reaches the yml opening match of a line with 240,000 characters of repeated yml text within the time limit', () => {
    const markdown = `<details><summary>LLM Context</summary>\n~~~yml ${'yml`'.repeat(60_000)}\na: 1\n~~~\n</details>`;
    const fence = yamlFenceScanner.find(markdown);

    expect(markdown.slice(fence?.start, fence?.end)).toBe('a: 1\n');
  }, 2000);

  it('finds a yml fence whose info string is 300,000 characters of repeated openers within the time limit', () => {
    const markdown = `~~~yml ${'~~~yml '.repeat(50_000)}\na: 1\n~~~\n`;
    const fence = yamlFenceScanner.find(markdown);

    expect(markdown.slice(fence?.start, fence?.end)).toBe('a: 1\n');
  }, 2000);

  it('does not open a backtick fence whose info string holds 300,000 characters of backticks', () => {
    const markdown = `\`\`\`yml ${'```yml'.repeat(50_000)}\na: 1\n\`\`\`\n`;

    expect(yamlFenceScanner.find(markdown)).toBe(undefined);
  }, 2000);
});
