<script lang="ts">
  import { toasts } from '../toasts.svelte.ts';

  /** In the place of a dialog whose file did not arrive: says so and leaves the screen usable. */
  const { onclose }: { onclose: () => void } = $props();

  $effect(() => {
    toasts.show('No se ha podido abrir. Comprueba la conexión y vuelve a intentarlo.');
    onclose();
  });
</script>
