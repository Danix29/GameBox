<script lang="ts">
  import { shuffle } from '@gamebox/core/random';
  import { tick } from 'svelte';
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

  let list: HTMLElement;

  /** Enter writes the next one, and from the last one adds another. */
  async function goOn(event: KeyboardEvent, index: number) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (index === names.length - 1) {
      if (names.length >= max) return;
      onchange([...names, nextName(names)]);
      await tick();
    }
    list.querySelectorAll('input')[index + 1]?.focus();
  }

  const rename = (index: number, name: string) =>
    onchange(names.map((other, position) => (position === index ? name : other)));
</script>

<fieldset class="grid gap-2" bind:this={list}>
  <legend class="mb-2 text-lg font-semibold">{label}</legend>
  {#each names as name, index (index)}
    <div class="flex gap-2">
      <input
        class="input"
        value={name}
        maxlength="40"
        autocomplete="off"
        aria-label="Nombre {index + 1}"
        onfocus={(event) => event.currentTarget.select()}
        enterkeyhint="next"
        onkeydown={(event) => goOn(event, index)}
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
  <div class="mt-1 flex flex-wrap gap-2">
    <button
      type="button"
      class="btn btn-quiet"
      disabled={names.length >= max}
      onclick={() => onchange([...names, nextName(names)])}
    >
      <Icon name="plus" size={16} /> Añadir
    </button>
    {#if names.length > 2}
      <button type="button" class="btn btn-quiet" onclick={() => onchange(shuffle(names, Math.random))}>Mezclar el orden</button>
    {/if}
  </div>
</fieldset>
