<script lang="ts">
  import { PersonAvatarPhoto } from '#lib/people/person-avatar-photo.ts';
  import { Initials } from '#lib/shell/initials.ts';

  let {
    name,
    avatarUrl,
    size = 20,
  }: {
    /** The person's name, which is the photo's alt text and, shortened, the fallback. */
    name: string;
    /** `null` shows initials. A photo that fails to load does too. */
    avatarUrl: string | null;
    /** Pixels, square. Ask the photo's source for about twice this, so it stays sharp. */
    size?: number;
  } = $props();

  let failedUrl = $state<string | null>(null);
  let photo = $derived(PersonAvatarPhoto.shown({ avatarUrl, failedUrl }));
</script>

<span
  class="person-avatar"
  style:--person-avatar-size={`${size}px`}
  style:font-size={`${Math.round(size * 0.4)}px`}
>
  {#if photo !== null}
    <img
      src={photo}
      alt={name}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      referrerpolicy="no-referrer"
      onerror={() => (failedUrl = photo)}
    />
  {:else}
    <span role="img" aria-label={name}>{Initials.of(name)}</span>
  {/if}
</span>

<style>
  .person-avatar {
    display: inline-grid;
    flex: none;
    place-items: center;
    box-sizing: border-box;
    width: var(--person-avatar-size);
    height: var(--person-avatar-size);
    overflow: hidden;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-pill);
    background: var(--faint);
    font-weight: var(--font-weight-semibold);
    letter-spacing: 0.02em;
    line-height: 1;
    color: var(--ink-muted);
    vertical-align: middle;
  }

  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
</style>
