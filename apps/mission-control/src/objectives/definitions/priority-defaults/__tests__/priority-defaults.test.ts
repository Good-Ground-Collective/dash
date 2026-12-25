import { describe, expect, it } from 'vitest';

import { PriorityDefaults } from '#src/objectives/definitions/priority-defaults/priority-defaults.ts';

describe('PriorityDefaults.of', () => {
  it.each([
    ['P1', 'P1'],
    ['p2 - soon', 'P2'],
    [' P 3', 'P3'],
    ['P2 2026 goals', 'P2'],
    ['Urgent', 'P1'],
    ['HIGHEST', 'P1'],
    ['critical', 'P1'],
    [' High ', 'P1'],
    ['Medium', 'P2'],
    ['Low', 'P3'],
    ['Low est', 'P3'],
    ['P4', null],
    ['P10', null],
    ['Highly unlikely', null],
    ['Blocker', null],
    ['', null],
  ])('gives %j the priority %s', (value, priority) => {
    expect(PriorityDefaults.of(value)).toBe(priority);
  });
});

describe('PriorityDefaults.ofLabel', () => {
  it.each([
    ['P1', 'P1'],
    ['P2 - Soon', 'P2'],
    ['High', null],
    ['P 1', null],
    ['bug', null],
  ])('reads %j as %s', (label, priority) => {
    expect(PriorityDefaults.ofLabel(label)).toBe(priority);
  });
});
