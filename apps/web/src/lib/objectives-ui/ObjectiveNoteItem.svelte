<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance, type SubmitFunction } from '$app/forms';
  import { page } from '$app/state';
  import { ObjectivePageRefresh } from '#lib/objectives/detail/objective-page-refresh.ts';
  import { ObjectiveTabs } from '#lib/objectives/tabs/objective-tabs.ts';
  import type { ObjectiveNoteRow } from '#lib/objectives/notes/objective-note-row.ts';

  /**
   * One note: what it says, who wrote it and when, and the owner's ways to edit it and, after a
   * confirmation, delete it.
   */
  let {
    row,
    message = null,
  }: {
    row: ObjectiveNoteRow;
    /** Why Mission Control didn't take the owner's change to this note. */
    message?: string | null;
  } = $props();

  let editor = $state<HTMLDetailsElement>();
  let confirmation = $state<HTMLDetailsElement>();
  let scripted = $state(false);

  $effect(() => {
    scripted = true;
  });

  const saved: SubmitFunction =
    () =>
    async ({ result, update }) => {
      await ObjectivePageRefresh.updateThenReload(update, { reset: false });
      if (result.type === 'success' && editor !== undefined)
        editor.open = false;
    };

  function cancelDelete(): void {
    if (confirmation !== undefined) confirmation.open = false;
  }
</script>

<li class="note" data-note={row.id}>
  <div class="head">
    {#if row.isNew}
      <span class="tag new" data-part="note-new">New</span>
    {/if}
    {#if row.replacement !== null}
      <span class="tag" data-part="note-replaced">Replaced</span>
    {/if}
    {#if row.fixed !== null}
      <span class="tag" data-part="note-fixed">
        {row.fixed ? 'Fixed' : 'Not fixed'}
      </span>
    {/if}
  </div>
  <dl class="fields">
    {#each row.fields.filter((field) => field.value !== '') as field (field.name)}
      <div class="field" data-field={field.name}>
        <dt>{field.label}</dt>
        <dd>{field.value}</dd>
      </div>
    {/each}
  </dl>
  <p class="meta" data-part="note-meta">
    <span data-part="note-author">{row.author}</span>
    {#if row.place !== null}
      <span data-part="note-place">{row.place}</span>
    {/if}
    {#if row.ticket !== null}
      <span data-part="note-ticket">{row.ticket}</span>
    {/if}
    <time datetime={row.writtenAtIso} data-part="note-time">
      {row.writtenAt}
    </time>
  </p>
  {#if row.replacement !== null}
    <p class="replacement" data-part="note-replacement">
      Replaced by: {row.replacement.headline}
      <span class="meta">
        {[
          row.replacement.author,
          row.replacement.place,
          row.replacement.writtenAt,
        ]
          .filter((part) => part !== null)
          .join(' · ')}
      </span>
    </p>
  {/if}

  <div class="actions">
    <details bind:this={editor} class="edit">
      <summary class="auth-button quiet">Edit</summary>
      <form
        class="auth-form form"
        method="POST"
        action={ObjectiveTabs.action({ url: page.url, name: 'editNote' })}
        use:enhance={saved}
      >
        <input type="hidden" name="noteId" value={row.id} />
        {#each row.fields as field (field.name)}
          <div class="auth-field">
            <label for={`${row.id}-${field.name}`}>{field.label}</label>
            <textarea
              id={`${row.id}-${field.name}`}
              name={field.name}
              maxlength={field.limit}
              rows="2">{field.value}</textarea
            >
          </div>
        {/each}
        <button type="submit" class="auth-button">Save</button>
      </form>
    </details>
    <details bind:this={confirmation} class="delete">
      <summary class="auth-button quiet">Delete</summary>
      <form
        class="confirm"
        method="POST"
        action={ObjectiveTabs.action({ url: page.url, name: 'deleteNote' })}
        use:enhance={ObjectivePageRefresh.submitted}
      >
        <input type="hidden" name="noteId" value={row.id} />
        <p class="explain">
          Agents stop recalling this note in new sessions. This can’t be undone.
        </p>
        <div class="choices">
          <button type="submit" class="auth-button quiet"> Delete note </button>
          {#if scripted}
            <button
              type="button"
              class="auth-button quiet"
              onclick={cancelDelete}
            >
              Cancel
            </button>
          {/if}
        </div>
      </form>
    </details>
  </div>
  {#if message !== null}
    <p class="refusal auth-error" role="alert">{message}</p>
  {/if}
</li>

<style>
  .note {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
    padding: var(--space-3) 0;
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .head:empty {
    display: none;
  }

  .tag {
    padding: 0 var(--space-2);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-pill);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    color: var(--ink-muted);
  }

  .tag.new {
    border-color: var(--warn);
    background: var(--warn-surface);
    color: var(--warn);
  }

  .fields {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    font-size: var(--font-size-sm);
  }

  .field {
    display: grid;
    gap: 0;
  }

  dt {
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    color: var(--ink-muted);
  }

  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-2);
    margin: 0;
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .replacement {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding-left: var(--space-3);
    border-left: var(--border-divider) solid var(--line-divider);
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: var(--space-2);
  }

  details {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
  }

  details[open] {
    flex: 1 1 100%;
  }

  summary {
    list-style: none;
  }

  summary::-webkit-details-marker {
    display: none;
  }

  .form,
  .confirm {
    min-width: 0;
    padding: var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
  }

  .confirm {
    display: grid;
    gap: var(--space-2);
  }

  .explain {
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .refusal {
    margin: 0;
    font-size: var(--font-size-xs);
  }
</style>
