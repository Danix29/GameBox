<script lang="ts">
  import { Action } from '../action.svelte.ts';

  const {
    title,
    body,
    confirmLabel,
    phrase = '',
    onconfirm,
    onclose,
  }: {
    title: string;
    body: string;
    confirmLabel: string;
    /** When set, the person must type it before confirming. */
    phrase?: string;
    onconfirm: () => Promise<void>;
    onclose: () => void;
  } = $props();

  const id = $props.id();
  const action = new Action();
  let typed = $state('');
  let dialog: HTMLDialogElement;

  $effect(() => dialog.showModal());

  async function confirm(event: SubmitEvent) {
    event.preventDefault();
    if (await action.run(onconfirm)) onclose();
  }
</script>

<dialog
  bind:this={dialog}
  {onclose}
  aria-labelledby="{id}-title"
  class="panel m-auto w-[min(28rem,calc(100vw-2rem))] text-ink"
>
  <form class="grid gap-4" onsubmit={confirm}>
    <h2 id="{id}-title">{title}</h2>
    <p>{body}</p>
    {#if phrase}
      <label class="field">
        Escribe {phrase} para confirmar
        <input class="input" bind:value={typed} autocomplete="off" autocapitalize="none" required />
      </label>
    {/if}
    {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
    <div class="flex flex-wrap justify-end gap-3">
      <button type="button" class="btn btn-quiet" onclick={() => dialog.close()}>Cancelar</button>
      <button
        class="btn btn-danger"
        disabled={action.busy || (phrase !== '' && typed.trim() !== phrase)}
      >
        {confirmLabel}
      </button>
    </div>
  </form>
</dialog>
