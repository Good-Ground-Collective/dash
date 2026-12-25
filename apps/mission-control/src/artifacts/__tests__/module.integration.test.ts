import { readFileSync } from 'node:fs';

import { agentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { describe, expect, inject, it } from 'vitest';

import { ArtifactMemberDatabaseCases } from '#src/artifacts/__tests__/support/members/artifact-member-database-cases.ts';
import { ValidationSamples } from '#src/artifacts/services/artifact-validation/__tests__/support/validation-samples.ts';

const skillDirectory = new URL(
  '../../../../../plugins/dash-heartbeats/skills/dash-artifacts/',
  import.meta.url,
);

class ShippedSkill {
  static read(file: string): string {
    return readFileSync(new URL(file, skillDirectory), 'utf8');
  }
}

describe('the pages the dash-artifacts skill ships', () => {
  it.each([
    'template.html',
    'examples/choose-two-variants/a.html',
    'examples/choose-two-variants/b.html',
  ])('%s passes Mission Control validation', (file) => {
    expect(
      ValidationSamples.problems({ content: ShippedSkill.read(file) }),
    ).toEqual([]);
  });
});

describe('the question the dash-artifacts skill ships', () => {
  const question = agentQuestion.schema.parse(
    JSON.parse(ShippedSkill.read('examples/choose-two-variants/question.json')),
  );

  it('ties each option to a variant of an artifact it lists', () => {
    const listed = question.payload.artifacts?.map(
      ({ artifactId }) => artifactId,
    );
    const variants = question.payload.questions.flatMap(({ options }) =>
      options.map(({ variant }) => variant),
    );

    expect(variants.map((variant) => variant?.key)).toEqual(['A', 'B']);
    expect(variants.map((variant) => variant?.artifactId)).toEqual([
      listed?.[0],
      listed?.[0],
    ]);
  });
});

ArtifactMemberDatabaseCases.define(inject('databaseUrl'));
