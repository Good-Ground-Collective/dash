<script lang="ts">
  import CopyOnceDialog from '#lib/dialogs-ui/CopyOnceDialog.svelte';

  let {
    secret,
    accountName,
    onDone,
  }: { secret: string | null; accountName: string; onDone: () => void } =
    $props();
</script>

<CopyOnceDialog
  value={secret}
  title="Copy the key for {accountName}"
  fieldId="revealed-key"
  fieldLabel="API key"
  copyLabel="Copy"
  copyFailed="Couldn’t copy. Select the key and copy it yourself."
  doneLabel="I’ve stored it"
  {onDone}
>
  {#snippet description()}
    <p>
      This is the only time Dash shows it. Dash keeps a hash, so a lost key
      can’t be recovered: issue a new one instead.
    </p>
  {/snippet}
  {#snippet footnote()}
    <p class="hint">
      Send it as <code>Authorization: Bearer &lt;key&gt;</code>.
    </p>
  {/snippet}
</CopyOnceDialog>

<style>
  p {
    color: var(--ink-muted);
  }

  .hint {
    font-size: var(--font-size-sm);
  }

  code {
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
  }
</style>
