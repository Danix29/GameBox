<script lang="ts">
  import { nextName } from '../names.ts';
  import Icon from './Icon.svelte';

  const {
    names,
    label = 'Jugadores',
    min = 1,
    max = 20,
    onchange,
  }: {
    names: readonly string[];
    label?: string;
    min?: number;
    max?: number;
    onchange: (names: string[]) => void;
  } = $props();

  const rename = (index: number, name: string) =>
    onchange(names.map((other, position) => (position === index ? name : other)));
</script>

<fieldset class="grid gap-2">
  <legend class="mb-2 font-display text-lg font-semibold">{label}</legend>
  {#each names as name, index (index)}
    <div class="flex gap-2">
      <input
        class="input"
        value={name}
        maxlength="40"
        autocomplete="off"
        aria-label="Nombre {index + 1}"
        onfocus={(event) => event.currentTarget.select()}
        oninput={(event) => rename(index, event.currentTarget.value)}
      />
      <button
        type="button"
        class="btn btn-quiet px-3"
        aria-label="Quitar a {name || `la persona ${index + 1}`}"
        disabled={names.length <= min}
        onclick={() => onchange(names.filter((_, position) => position !== index))}
      >
        <Icon name="close" size={14} />
      </button>
    </div>
  {/each}
  <button
    type="button"
    class="btn btn-quiet mt-1 justify-self-start"
    disabled={names.length >= max}
    onclick={() => onchange([...names, nextName(names)])}
  >
    <Icon name="plus" size={16} /> Añadir
  </button>
</fieldset>
