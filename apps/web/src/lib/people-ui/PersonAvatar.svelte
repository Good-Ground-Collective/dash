<script lang="ts">
  import { PersonAvatarPhoto } from '#lib/people/person-avatar-photo.ts';
  import { Initials } from '#lib/shell/initials.ts';

  let {
    name,
    avatarUrl,
    size = 'sm',
    decorative = false,
  }: {
    /** The person's name, which is the photo's alt text and, shortened, the fallback. */
    name: string;
    /** `null` shows initials. A photo that fails to load does too. */
    avatarUrl: string | null;
    /** `sm` is 20px, for rows. `md` is 36px, for the account menu. Both are square. */
    size?: 'sm' | 'md';
    /** True where the text beside the avatar already names the person, so assistive technology skips it. */
    decorative?: boolean;
  } = $props();

  let failedUrl = $state<string | null>(null);
  let pixels = $derived(size === 'md' ? 36 : 20);
  let photo = $derived(PersonAvatarPhoto.shown({ avatarUrl, failedUrl }));
</script>

<span class="person-avatar" data-size={size}>
  {#if photo !== null}
    <img
      src={photo}
      alt={decorative ? '' : name}
      width={pixels}
      height={pixels}
      loading="lazy"
      decoding="async"
      referrerpolicy="no-referrer"
      onerror={() => (failedUrl = photo)}
    />
  {:else}
    {#if decorative}
      <span aria-hidden="true">{Initials.of(name)}</span>
    {:else}
      <span role="img" aria-label={name}>{Initials.of(name)}</span>
    {/if}
  {/if}
</span>

<style>
  .person-avatar {
    display: inline-grid;
    flex: none;
    place-items: center;
    box-sizing: border-box;
    width: 1.25rem;
    height: 1.25rem;
    overflow: hidden;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-pill);
    background: var(--faint);
    font-weight: var(--font-weight-semibold);
    letter-spacing: 0.02em;
    line-height: 1;
    color: var(--ink-muted);
    vertical-align: middle;
    font-size: var(--font-size-2xs);
  }

  .person-avatar[data-size='md'] {
    width: 2.25rem;
    height: 2.25rem;
    font-size: var(--font-size-xs);
  }

  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
</style>
