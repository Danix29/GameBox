<script lang="ts">
  import { personKey, type PersonRef } from '@gamebox/core/hangouts/expenses';

  const {
    label,
    crowd,
    current,
    onchange,
  }: { label: string; crowd: readonly PersonRef[]; current: PersonRef; onchange: (person: PersonRef) => void } = $props();
</script>

<!-- One phone for everyone: whoever has it says who they are. -->
<label class="field">
  {label}
  <select
    class="input"
    value={personKey(current)}
    onchange={(event) => {
      const person = crowd.find((other) => personKey(other) === event.currentTarget.value);
      if (person) onchange(person);
    }}
  >
    {#each crowd as person (personKey(person))}<option value={personKey(person)}>{person.name}</option>{/each}
  </select>
</label>
