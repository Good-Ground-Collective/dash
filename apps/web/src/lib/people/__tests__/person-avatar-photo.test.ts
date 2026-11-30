import { describe, expect, it } from 'vitest';
import { PersonAvatarPhoto } from '#lib/people/person-avatar-photo.ts';

const photo = 'https://avatars.githubusercontent.com/u/1?s=40';

describe('PersonAvatarPhoto', () => {
  it('draws the photo while it has not failed', () => {
    expect(PersonAvatarPhoto.shown({ avatarUrl: photo, failedUrl: null })).toBe(
      photo,
    );
  });

  it('falls back to initials when there is no photo', () => {
    expect(PersonAvatarPhoto.shown({ avatarUrl: null, failedUrl: null })).toBe(
      null,
    );
  });

  it('falls back to initials once the photo failed to load, so no broken image shows', () => {
    expect(
      PersonAvatarPhoto.shown({ avatarUrl: photo, failedUrl: photo }),
    ).toBe(null);
  });

  it('tries a new photo after another one failed', () => {
    const other = 'https://avatars.githubusercontent.com/u/2?s=40';

    expect(
      PersonAvatarPhoto.shown({ avatarUrl: other, failedUrl: photo }),
    ).toBe(other);
  });
});
