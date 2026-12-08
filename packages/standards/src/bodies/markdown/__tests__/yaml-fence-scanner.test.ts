import { describe, expect, it } from 'vitest';

import { CountingProbe } from '#src/bodies/__tests__/support/counting-probe.js';
import {
  LineYamlFenceScanner,
  yamlFenceScanner,
} from '#src/bodies/markdown/yaml-fence-scanner.js';

describe('yamlFenceScanner', () => {
  it('returns the content offsets of a yaml fence', () => {
    const markdown = 'a\n```yaml\nsize: epic\nx: 1\n```\nb\n';
    const fence = yamlFenceScanner.find(markdown);

    expect(markdown.slice(fence?.start, fence?.end)).toBe('size: epic\nx: 1');
    expect(fence?.empty).toBe(false);
  });

  it('accepts yml and tilde fences and indentation of up to three spaces', () => {
    const markdown = '  ~~~yml\n  size: ticket\n   ~~~\n';
    const fence = yamlFenceScanner.find(markdown);

    expect(markdown.slice(fence?.start, fence?.end)).toBe('  size: ticket');
    expect(fence?.indent).toBe('  ');
  });

  it('closes on a fence indented by a space', () => {
    const markdown = '```yaml\nsize: epic\n ```\n';
    const fence = yamlFenceScanner.find(markdown);

    expect(markdown.slice(fence?.start, fence?.end)).toBe('size: epic');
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

  it('excludes the CRLF of the last content line', () => {
    const markdown = '```yaml\r\na: 1\r\n```\r\n';
    const fence = yamlFenceScanner.find(markdown);

    expect(markdown.slice(fence?.start, fence?.end)).toBe('a: 1');
  });

  it('reads repeated fence openers on one line in linear work', () => {
    const count = (size: number): CountingProbe => {
      const probe = new CountingProbe();

      new LineYamlFenceScanner(probe).find(
        `<details><summary>LLM Context</summary>${'```yml'.repeat(size)}</details>`,
      );

      return probe;
    };

    expect(count(1000).characters).toBeGreaterThan(5000);
    expect(CountingProbe.isLinear(count(1000), count(4000))).toBe(true);
  });
});
