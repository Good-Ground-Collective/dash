import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ToolInputProblems } from '#src/services/tool-server/tool-input/tool-input-problems.js';

const inputProblems = new ToolInputProblems({
  schema: z.object({
    groups: z
      .array(
        z.object({
          name: z.string().min(2).max(3),
          members: z
            .array(z.object({ id: z.uuid() }))
            .min(2)
            .max(2),
        }),
      )
      .min(1)
      .max(2)
      .optional(),
    context: z.string().min(2).max(4).optional(),
  }),
});

const id = '019c0000-0000-7000-8000-000000000001';
const group = { name: 'abc', members: [{ id }, { id }] };

describe('ToolInputProblems', () => {
  it('finds nothing in a call the schema accepts', () => {
    expect(inputProblems.in({ groups: [group, group] })).toEqual([]);
  });

  it('reports each schema issue with the dotted path of its field', () => {
    expect(
      inputProblems.in({ groups: [{ ...group, name: 'Long' }], context: 4 }),
    ).toEqual([
      {
        path: 'groups.0.name',
        message: 'Too big: expected string to have <=3 characters',
      },
      {
        path: 'context',
        message: 'Invalid input: expected string, received number',
      },
    ]);
  });

  it('gives the whole input an empty path', () => {
    expect(inputProblems.in('text')).toEqual([
      { path: '', message: 'Invalid input: expected object, received string' },
    ]);
  });
});

describe('ToolInputProblems for a list over its limit', () => {
  it('reports only the limit when every entry is fine', () => {
    expect(inputProblems.in({ groups: [group, group, group] })).toEqual([
      {
        path: 'groups',
        message: 'Too big: expected array to have <=2 items',
      },
    ]);
  });

  it('reports the problems inside its entries, through every list that is also over its limit, at their own indexes', () => {
    expect(
      inputProblems.in({
        groups: [
          group,
          'not a group',
          {
            name: 'a',
            members: [{ id }, { id: 'x' }, { id }, 7],
          },
          { ...group, members: [{ id: 'y' }] },
        ],
        context: 'c',
      }),
    ).toEqual([
      {
        path: 'groups',
        message: 'Too big: expected array to have <=2 items',
      },
      {
        path: 'groups.1',
        message: 'Invalid input: expected object, received string',
      },
      {
        path: 'groups.2.name',
        message: 'Too small: expected string to have >=2 characters',
      },
      {
        path: 'groups.2.members',
        message: 'Too big: expected array to have <=2 items',
      },
      { path: 'groups.2.members.1.id', message: 'Invalid UUID' },
      {
        path: 'groups.2.members.3',
        message: 'Invalid input: expected object, received number',
      },
      { path: 'groups.3.members.0.id', message: 'Invalid UUID' },
      {
        path: 'groups.3.members',
        message: 'Too small: expected array to have >=2 items',
      },
      {
        path: 'context',
        message: 'Too small: expected string to have >=2 characters',
      },
    ]);
  });
});

describe('ToolInputProblems for a value of the wrong type', () => {
  it.each([
    { given: 'a string under the minimum', groups: '' },
    { given: 'a string over the limit', groups: 'long' },
  ])('reports only the type of a list given as $given', ({ groups }) => {
    expect(inputProblems.in({ groups })).toEqual([
      {
        path: 'groups',
        message: 'Invalid input: expected array, received string',
      },
    ]);
  });

  it.each([
    { given: 'an array under the minimum', context: [], received: 'array' },
    {
      given: 'an array over the limit',
      context: [1, 2, 3, 4, 5],
      received: 'array',
    },
    {
      given: 'an object with a length',
      context: { length: 9 },
      received: 'object',
    },
  ])(
    'reports only the type of a text given as $given',
    ({ context, received }) => {
      expect(inputProblems.in({ context })).toEqual([
        {
          path: 'context',
          message: `Invalid input: expected string, received ${received}`,
        },
      ]);
    },
  );
});
