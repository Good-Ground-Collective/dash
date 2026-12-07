import { describe, expect, it } from 'vitest';
import { QuestionStudioLink } from '#lib/questions/question-studio-link.ts';

describe('QuestionStudioLink', () => {
  it('sends the Studio link to the question stack until Studio renders there', () => {
    expect(() => QuestionStudioLink.load()).toThrow(
      expect.objectContaining({ status: 303, location: '/?needsYou=open' }),
    );
  });
});
