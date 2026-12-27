<script lang="ts">
  import { onMount } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { page } from '$app/state';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { ObjectiveNoteArea } from '#lib/objectives/notes/objective-note-area.ts';
  import type { ObjectiveNoteResult } from '#lib/objectives/notes/objective-note-result.ts';
  import { ObjectiveNoteRows } from '#lib/objectives/notes/objective-note-rows.ts';
  import { ObjectiveNotesSeenMark } from '#lib/objectives/notes/seen/objective-notes-seen-mark.ts';
  import type { ObjectiveNotesState } from '#lib/objectives/notes/objective-notes-state.ts';
  import ObjectiveNoteItem from '#lib/objectives-ui/ObjectiveNoteItem.svelte';

  /**
   * What agents and the owner wrote down for the objective, grouped by kind. A note that arrived
   * since the mission last resumed carries a “New” marker, which it keeps while the section stays
   * shown. Once the section runs in the browser, Mission Control counts the notes it read as seen,
   * unless the area filter hides a new one. Problems can be narrowed to one area through the
   * address's `area`, so a narrowed view can be shared and reloaded.
   */
  let {
    notes,
    area,
    result = null,
  }: {
    notes: ObjectiveNotesState;
    area: string | null;
    /** What the last edit or delete of a note came to. */
    result?: ObjectiveNoteResult['note'] | null;
  } = $props();

  const seenAsNew = new SvelteSet<string>();
  let now = $state(new Date());
  let ready = $state(false);

  $effect(() => {
    void ObjectiveNotesSeenMark.postIfDue({
      notes,
      area,
      fetch: (input, init) => fetch(input, init),
    });
  });

  $effect(() => {
    if (notes.status !== 'loaded') return;
    for (const note of notes.notes) {
      if (note.isNew) seenAsNew.add(note.noteId);
    }
  });

  onMount(() => {
    ready = true;
    return new ClockRefresh({
      refresh: () => {
        now = new Date();
      },
    }).start();
  });

  let groups = $derived(
    notes.status === 'loaded'
      ? ObjectiveNoteRows.groups({
          notes: notes.notes.map((note) => ({
            ...note,
            isNew: note.isNew || seenAsNew.has(note.noteId),
          })),
          area,
          now,
          viewerId: page.data['viewer']?.id ?? null,
        })
      : [],
  );

  let areas = $derived(
    notes.status === 'loaded'
      ? ObjectiveNoteArea.optionsOf({ notes: notes.notes, area })
      : [],
  );

  let form = $state<HTMLFormElement | null>(null);
</script>

<section
  class="notes"
  aria-labelledby="notes-title"
  data-part="objective-notes"
>
  <h2 id="notes-title">Notes</h2>
  {#if notes.status === 'failed'}
    <p class="notice" role="alert" data-part="notes-failed">
      Mission Control didn’t send the notes. Reload to try again; the rest of
      the page still works.
    </p>
  {:else}
    {#if areas.length > 0}
      <form
        class="filter"
        method="GET"
        role="search"
        bind:this={form}
        data-part="notes-area-filter"
        data-ready={ready ? '' : undefined}
      >
        <input type="hidden" name="tab" value="notes" />
        <label>
          <span>Problem area</span>
          <select
            name={ObjectiveNoteArea.PARAM}
            onchange={() => form?.requestSubmit()}
          >
            <option value="" selected={area === null}>All areas</option>
            {#each areas as option (option)}
              <option value={option} selected={area === option}>
                {option}
              </option>
            {/each}
          </select>
        </label>
        <button type="submit" class="apply">Show</button>
      </form>
    {/if}
    {#each groups as group (group.key)}
      <section
        class="group"
        aria-labelledby={`notes-${group.key}`}
        data-group={group.key}
      >
        <h3 id={`notes-${group.key}`}>
          {group.title}
          <span class="count">{group.rows.length}</span>
        </h3>
        <ul class="list">
          {#each group.rows as row (row.id)}
            <ObjectiveNoteItem
              {row}
              message={result?.id === row.id ? result.message : null}
            />
          {/each}
        </ul>
      </section>
    {:else}
      <p class="empty" data-part="notes-empty">
        None yet. When an agent working on this objective records a decision, a
        problem, an observation or a handoff, it shows here.
      </p>
    {/each}
  {/if}
</section>

<style>
  .notes {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
    padding: var(--space-4) var(--space-5);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  h2 {
    font-family: var(--font-display);
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  h3 {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
  }

  .count {
    font-weight: var(--font-weight-regular);
    color: var(--ink-muted);
  }

  .group + .group {
    border-top: var(--border-divider) solid var(--line-divider);
    padding-top: var(--space-3);
  }

  .list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .list > :global(li + li) {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .filter {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: var(--space-2);
  }

  .filter label {
    display: grid;
    gap: var(--space-1);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    color: var(--ink-muted);
  }

  select,
  .apply {
    box-sizing: border-box;
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
  }

  .apply {
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  .empty {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .notice {
    padding: var(--space-3);
    border-radius: var(--radius-control);
    background: var(--warn-surface);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }
</style>
