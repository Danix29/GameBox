<script lang="ts">
  import type { Group } from '@gamebox/core';
  import type { BuiltinSlug, Visibility } from '@gamebox/core/constants';
  import { importPack, isTierAllowed, packInputSchema } from '@gamebox/core/party/packs';
  import { PACK_BYTES_MAX, PACK_TIERS, PARTY_RULES } from '@gamebox/core/party/types';
  import { Action } from '../../lib/action.svelte.ts';
  import { loadGroups } from '../../lib/people.ts';
  import Chip from '../../lib/components/Chip.svelte';
  import { db, type PackRow } from '../../lib/db.ts';
  import { UserError } from '../../lib/errors.ts';
  import { options, VISIBILITY_LABELS } from '../../lib/labels.ts';
  import { storePack } from '../../lib/pack-sync.ts';
  import { session } from '../../lib/session.svelte.ts';
  import { TIER_LABELS, type Company } from './choices.ts';
  import { readText, toText } from './pack-text.ts';
  import { packs } from './packs.svelte.ts';

  const {
    game,
    company,
    pack,
    onclose,
  }: { game: BuiltinSlug; company: Company; pack: PackRow | null; onclose: () => void } = $props();

  const EXAMPLES: Readonly<Record<BuiltinSlug, string>> = {
    impostor: 'playa | Hay arena\npaella | Se come en domingo',
    tabu: 'playa | arena, mar, verano, sol\nguitarra | cuerdas, música, tocar',
    pictionary: 'faro\nmontaña rusa',
    mimica: 'planchar\nperder el autobús',
    quien_soy: 'Don Quijote | Personaje de libro\nCleopatra | Historia',
    espia: 'hospital | médico, paciente, enfermera, visita',
    hombres_lobo: 'La campana sonó a medianoche y nadie abrió la puerta.',
    codenames: 'puente\nluna\ncorona',
  };

  // The editor starts from the pack and from then on is on its own: whoever uses it gives it a key.
  // svelte-ignore state_referenced_locally
  let draft = $state({
    title: pack?.title ?? '',
    tier: pack?.age_tier ?? ('family' as const),
    text: toText(pack?.words ?? [], game),
    visibility: pack?.visibility ?? ('private' as Visibility),
    groupId: pack?.owner_group_id ?? '',
  });
  let groups = $state.raw<readonly Group[]>([]);
  let notice = $state('');
  const saving = new Action();
  const reading = new Action();
  const read = $derived(readText(draft.text, game));

  $effect(() => {
    if (!session.profile) return;
    loadGroups().then((rows) => (groups = rows), (error: unknown) => console.warn('Groups not available', error));
  });

  const importFile = (file: File | undefined) =>
    reading.run(async () => {
      if (!file) return;
      notice = '';
      const found = file.size > PACK_BYTES_MAX * 2 ? null : importPack(await file.text(), game);
      if (!found) throw new UserError('No se puede leer ese archivo. Tiene que ser JSON o CSV y pesar menos de 128 KB.');
      if (found.cards.length === 0) throw new UserError('En ese archivo no hay ninguna carta que sirva para este juego.');
      const cards: Record<string, (typeof read.cards)[number]> = {};
      for (const card of [...read.cards, ...found.cards]) cards[`=${card.text.toLowerCase()}`] ??= card;
      draft.text = toText(Object.values(cards), game);
      if (draft.title === '' && found.title) draft.title = found.title;
      if (found.tier && isTierAllowed(found.tier, company)) draft.tier = found.tier;
      notice = `Añadidas ${found.cards.length}.${found.skipped > 0 ? ` Se han quedado fuera ${found.skipped}: repetidas, vacías o sin lo que pide el juego.` : ''}`;
    });

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const isSaved = await saving.run(async () => {
      if (read.problems.length > 0) throw new UserError('Corrige antes las líneas marcadas.');
      const input = packInputSchema.safeParse({
        id: pack?.id ?? crypto.randomUUID(),
        game_type: game,
        title: draft.title,
        age_tier: draft.tier,
        words: read.cards,
        visibility: session.profile ? draft.visibility : 'private',
        owner_group_id: draft.visibility === 'group' ? draft.groupId || null : null,
      }).data;
      if (!input) throw new UserError('Falta el título, el grupo o las cartas, o el pack pesa más de 64 KB.');
      await storePack(db, input);
      if (session.profile) void packs.refresh();
    });
    if (isSaved) onclose();
  }
</script>

<form class="grid max-w-3xl gap-5" onsubmit={save}>
  <label class="field">
    Título
    <input class="input" bind:value={draft.title} maxlength="60" autocomplete="off" required />
  </label>

  <div role="group" aria-label="Para quién">
    <p class="mb-2 font-semibold">Para quién</p>
    <div class="flex flex-wrap gap-2">
      {#each PACK_TIERS.filter((tier) => isTierAllowed(tier, company)) as tier (tier)}
        <Chip pressed={draft.tier === tier} onclick={() => (draft.tier = tier)}>{TIER_LABELS[tier]}</Chip>
      {/each}
    </div>
  </div>

  <label class="field">
    Una carta por línea
    <textarea
      class="input min-h-72 py-3 font-normal"
      bind:value={draft.text}
      placeholder={EXAMPLES[game]}
      spellcheck="false"
      aria-describedby="pack-count"
    ></textarea>
  </label>
  <div class="-mt-3 grid gap-1" id="pack-count" aria-live="polite">
    <p class="hint">
      {read.cards.length} {read.cards.length === 1 ? 'carta' : 'cartas'}. Para jugar hacen falta {PARTY_RULES[game].minCards}.
    </p>
    {#each read.problems.slice(0, 5) as problem (problem)}<p class="text-danger">{problem}</p>{/each}
    {#if read.problems.length > 5}<p class="text-danger">Y {read.problems.length - 5} más.</p>{/if}
  </div>

  <div class="panel grid gap-2">
    <label class="field">
      Traer de un archivo JSON o CSV
      <input
        type="file"
        accept=".json,.csv,.txt"
        class="max-w-full font-normal"
        disabled={reading.busy}
        onchange={(event) => {
          const input = event.currentTarget;
          void importFile(input.files?.[0]).then(() => (input.value = ''));
        }}
      />
    </label>
    <p class="hint">El CSV lleva las columnas texto, pista y prohibidas (separadas con barras). También vale una lista de palabras.</p>
    {#if notice}<p role="status">{notice}</p>{/if}
    {#if reading.error}<p class="text-danger" role="alert">{reading.error}</p>{/if}
  </div>

  {#if session.profile}
    <div class="grid gap-3 sm:grid-cols-2">
      <label class="field">
        Quién puede usarlo
        <select class="input" bind:value={draft.visibility}>
          {#each options(VISIBILITY_LABELS) as [value, label] (value)}<option {value} disabled={value === 'group' && groups.length === 0}>{label}</option>{/each}
        </select>
      </label>
      {#if draft.visibility === 'group'}
        <label class="field">
          Grupo
          <select class="input" bind:value={draft.groupId} required>
            <option value="" disabled>Elige uno</option>
            {#each groups as { id, name } (id)}<option value={id}>{name}</option>{/each}
          </select>
        </label>
      {/if}
    </div>
  {:else}
    <p class="hint">Se guarda en este dispositivo. Al entrar con tu cuenta se subirá y podrás compartirlo.</p>
  {/if}

  {#if saving.error}<p class="text-danger" role="alert">{saving.error}</p>{/if}
  <div class="flex flex-wrap gap-3">
    <button class="btn" disabled={saving.busy}>Guardar</button>
    <button type="button" class="btn btn-quiet" onclick={onclose}>Cancelar</button>
  </div>
</form>
