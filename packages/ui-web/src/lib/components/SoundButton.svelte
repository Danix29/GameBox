<script lang="ts">
  import { effects } from '../effects.svelte.ts';
  import Glyph from './Glyph.svelte';
</script>

<button
  type="button"
  class="btn btn-quiet px-3"
  aria-pressed={effects.soundOn}
  aria-label="Sonido"
  title={effects.soundOn ? 'Quitar el sonido' : 'Poner sonido'}
  onclick={() => effects.toggleSound()}
>
  <Glyph name={effects.soundOn ? 'sound' : 'muted'} size={20} />
</button>
