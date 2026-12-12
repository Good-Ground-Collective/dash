<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import type { HarnessUpdateControl } from '#lib/benches/harnesses/bench-harness-view.ts';
  import type { HarnessCell } from '#lib/benches/harnesses/harness-matrix.ts';
  import HarnessUpdateStatusLine from '#lib/benches-ui/HarnessUpdateStatusLine.svelte';

  let {
    cell,
    control,
    message = null,
  }: {
    cell: HarnessCell;
    control: HarnessUpdateControl | null;
    /** Why Mission Control didn't take an update asked for on this cell. */
    message?: string | null;
  } = $props();
</script>

{#if control !== null}
  {#if control.canRequest}
    <form class="update" method="POST" action="?/update" use:enhance>
      <input type="hidden" name="benchId" value={cell.benchId} />
      <input type="hidden" name="harnessId" value={cell.harnessId} />
      <button type="submit" class="auth-button quiet action">
        Update<span class="visually-hidden">
          {cell.harnessId} on {cell.benchName}
        </span>
      </button>
    </form>
  {/if}

  {#if control.update !== null}
    <HarnessUpdateStatusLine update={control.update} />
  {/if}

  {#if message !== null}
    <p class="refusal auth-error" role="alert">{message}</p>
  {/if}
{/if}

<style>
  .refusal {
    flex: 1 1 100%;
    margin: 0;
    font-size: var(--font-size-xs);
    text-align: left;
  }

  .action {
    min-height: var(--touch-target);
  }
</style>
