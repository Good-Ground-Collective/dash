import { describe, expect, it } from 'vitest';

import { parsePullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-parser.js';
import { renderPullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-renderer.js';

const sibling =
  '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\nA\n\n</details>\n\nProse.\n\n<details><summary>More</summary>\n\nB\n\n</details>\n';
const nested =
  '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\nA\n\n<details><summary>Inner</summary>\n\nI\n\n</details>\n\nTail.\n\n</details>\n\nAfter the wrapper.\n';

describe('the OTS Materials wrapper is matched to its own closing tag', () => {
  it('reads and edits only the first wrapper when another follows the prose', () => {
    const parsed = parsePullRequestBody(sibling);

    expect(parsed.otsMaterials).toBe('A');
    expect(renderPullRequestBody(parsed)).toBe(sibling);

    parsed.otsMaterials = 'Z';

    expect(renderPullRequestBody(parsed)).toBe(
      '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\nZ\n\n</details>\n\nProse.\n\n<details><summary>More</summary>\n\nB\n\n</details>\n',
    );
  });

  it('reads a nested block verbatim and keeps prose after the outer close', () => {
    const parsed = parsePullRequestBody(nested);
    const read = parsed.otsMaterials;

    expect(read).toBe(
      'A\n\n<details><summary>Inner</summary>\n\nI\n\n</details>\n\nTail.',
    );
    expect(renderPullRequestBody(parsed)).toBe(nested);

    parsed.otsMaterials = read;

    expect(renderPullRequestBody(parsed)).toBe(nested);

    parsed.otsMaterials = 'Z';

    expect(renderPullRequestBody(parsed)).toBe(
      '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\nZ\n\n</details>\n\nAfter the wrapper.\n',
    );
  });
});
