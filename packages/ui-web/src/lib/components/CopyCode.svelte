<script lang="ts">
  const { code, label }: { code: string; label: string } = $props();

  let feedback = $state('');

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      feedback = 'Copiado';
    } catch {
      feedback = 'No se pudo copiar. Selecciónalo a mano.';
    }
  }
</script>

<div class="flex flex-wrap items-center gap-3">
  <code class="font-sans text-lg font-semibold break-all select-all">{code}</code>
  <button type="button" class="btn btn-quiet" onclick={copy}>{label}</button>
  <span role="status" class="hint">{feedback}</span>
</div>
