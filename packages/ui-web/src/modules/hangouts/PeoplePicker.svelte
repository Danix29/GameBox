<script lang="ts">
  import { personKey, type PersonRef } from '@gamebox/core/hangouts/expenses';
  import Chip from '../../lib/components/Chip.svelte';
  import { guest, uniquePeople } from './crowd.ts';

  const {
    label,
    crowd,
    chosen,
    max,
    onchange,
  }: {
    label: string;
    crowd: readonly PersonRef[];
    chosen: readonly PersonRef[];
    max: number;
    onchange: (people: PersonRef[]) => void;
  } = $props();

  let name = $state('');
  // Whoever was typed by hand stays in the list even when not chosen.
  let typed = $state.raw<readonly PersonRef[]>([]);
  const everyone = $derived(uniquePeople([...crowd, ...typed, ...chosen]));
  const keys = $derived(chosen.map(personKey));

  const toggle = (person: PersonRef) =>
    onchange(
      keys.includes(personKey(person))
        ? chosen.filter((other) => personKey(other) !== personKey(person))
        : [...chosen, person].slice(0, max),
    );

  function add() {
    const person = guest(name);
    name = '';
    if (person.name === '') return;
    typed = [...typed, person];
    if (!keys.includes(personKey(person))) toggle(person);
  }
</script>

<fieldset class="grid gap-3">
  <legend class="mb-2 font-semibold">{label}</legend>
  <div class="flex flex-wrap gap-2">
    {#each everyone as person (personKey(person))}
      <Chip pressed={keys.includes(personKey(person))} onclick={() => toggle(person)}>{person.name}</Chip>
    {/each}
  </div>
  <div class="flex gap-2">
    <input
      class="input"
      bind:value={name}
      maxlength="40"
      placeholder="Otra persona"
      aria-label="Nombre de otra persona"
      autocomplete="off"
      onkeydown={(event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        add();
      }}
    />
    <button type="button" class="btn btn-quiet" disabled={name.trim() === ''} onclick={add}>Añadir</button>
  </div>
</fieldset>
