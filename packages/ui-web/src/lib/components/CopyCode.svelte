<script lang="ts">
  const { code, label }: { code: string; label: string } = $props();

  const SHOWN_MS = 3000;
  let feedback = $state('');
  let timer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(timer));

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      feedback = 'Copiado';
    } catch {
      feedback = 'No se pudo copiar. Selecciónalo a mano.';
    }
    clearTimeout(timer);
    timer = setTimeout(() => (feedback = ''), SHOWN_MS);
  }
</script>

<div class="flex flex-wrap items-center gap-3">
  <code class="font-sans text-lg font-semibold break-all select-all">{code}</code>
  <button type="button" class="btn btn-quiet" onclick={copy}>{label}</button>
  <span role="status" class="hint">{feedback}</span>
</div>
