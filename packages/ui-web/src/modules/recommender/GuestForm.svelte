<script lang="ts">
  import type { AgeTier } from '@gamebox/core/constants';
  import { AGE_TIER_LABELS, EXPERIENCE_LABELS, options } from '../../lib/labels.ts';
  import type { Guest } from './setup.ts';

  const {
    defaultName,
    onadd,
    onclose,
  }: { defaultName: string; onadd: (guest: Omit<Guest, 'id'>) => void; onclose: () => void } =
    $props();

  let name = $state('');
  let ageTier = $state<AgeTier>('adult_18_plus');
  let experienceLevel = $state<number | null>(null);

  function submit(event: SubmitEvent) {
    event.preventDefault();
    onadd({ name: name.trim() || defaultName, ageTier, experienceLevel });
    onclose();
  }
</script>

<form class="grid gap-3 sm:grid-cols-3" onsubmit={submit}>
  <label class="field">
    Nombre
    <!-- svelte-ignore a11y_autofocus -->
    <input class="input" bind:value={name} maxlength="40" placeholder={defaultName} autocomplete="off" autofocus />
  </label>
  <label class="field">
    Edad
    <select class="input" bind:value={ageTier}>
      {#each options(AGE_TIER_LABELS) as [tier, label] (tier)}<option value={tier}>{label}</option>{/each}
    </select>
  </label>
  <label class="field">
    Experiencia
    <select class="input" bind:value={experienceLevel}>
      <option value={null}>No lo sé</option>
      {#each EXPERIENCE_LABELS as label, index (label)}
        <option value={index + 1}>{index + 1}: {label}</option>
      {/each}
    </select>
  </label>
  <div class="flex flex-wrap gap-3 sm:col-span-3">
    <button class="btn">Añadir invitado</button>
    <button type="button" class="btn btn-quiet" onclick={onclose}>Cancelar</button>
  </div>
</form>
