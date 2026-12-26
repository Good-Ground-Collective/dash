<script lang="ts">
  import type { ChatAttachmentsSvelte } from '#lib/tasks/chat/chat-attachments.svelte.ts';

  /** The images picked for the next message, each of which can be taken off. */
  let { attachments }: { attachments: ChatAttachmentsSvelte } = $props();
</script>

<ul class="previews" aria-label="Attached images" data-part="chat-previews">
  {#each attachments.picked as image (image.key)}
    <li class="preview" data-part="chat-preview">
      <img src={image.previewUrl} alt={image.file.name} />
      <button
        type="button"
        class="remove"
        aria-label={`Remove ${image.file.name}`}
        onclick={() => attachments.remove(image.key)}
      >
        ×
      </button>
    </li>
  {/each}
</ul>

<style>
  .previews {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin: 0;
    padding: var(--space-1) var(--space-2);
    list-style: none;
  }

  .preview {
    position: relative;
    width: 5rem;
    height: 5rem;
  }

  .preview img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  .remove {
    position: absolute;
    top: calc(var(--space-1) * -1);
    right: calc(var(--space-1) * -1);
    width: var(--touch-target);
    height: var(--touch-target);
    padding: 0;
    border: 0;
    background: none;
    color: var(--ink);
    font-size: var(--font-size-lg);
    cursor: pointer;
  }

  .remove::before {
    content: '';
    position: absolute;
    inset: 0.5rem;
    z-index: -1;
    border-radius: 50%;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
  }
</style>
