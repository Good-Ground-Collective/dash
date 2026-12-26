<script lang="ts">
  import type { ChatSpeaker } from '#lib/tasks/chat/stream/chat-speakers.ts';
  import CharacterAvatar from '#lib/theme-ui/CharacterAvatar.svelte';

  /**
   * The avatar and name that head what the agent said and did in a row. It is not an item of the
   * transcript.
   */
  let { speaker }: { speaker: ChatSpeaker } = $props();
</script>

<li class="speaker" role="presentation" data-part="chat-speaker">
  <CharacterAvatar name={speaker.name} hue={speaker.hue} size="sm" />
  <span class="name">{speaker.name}</span>
</li>

<style>
  .speaker {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    list-style: none;
  }

  .name {
    min-width: 0;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    overflow-wrap: anywhere;
  }
</style>
