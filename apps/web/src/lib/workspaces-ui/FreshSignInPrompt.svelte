<script lang="ts">
  import '#lib/auth-ui/auth-form.css';

  let { busy, onConfirm }: { busy: boolean; onConfirm: () => void } = $props();
</script>

<div class="auth-notice reauth" role="alert">
  <span>Confirm it’s you</span>
  <button class="auth-button" type="button" disabled={busy} onclick={onConfirm}>
    Confirm with a passkey
  </button>
</div>

<style>
  .reauth {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }
</style>
