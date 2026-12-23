<script lang="ts">
  import type { BuiltinSlug } from '@gamebox/core/constants';
  import { exportPack, isTierAllowed } from '@gamebox/core/party/packs';
  import ConfirmDialog from '../../lib/components/ConfirmDialog.svelte';
  import ToolHeader from '../../lib/components/ToolHeader.svelte';
  import { db, type PackRow } from '../../lib/db.ts';
  import { downloadJson } from '../../lib/download.ts';
  import { dropPack } from '../../lib/pack-sync.ts';
  import { isUnderAge } from '../../lib/players.ts';
  import { preferences } from '../../lib/preferences.svelte.ts';
  import { session } from '../../lib/session.svelte.ts';
  import { PARTY } from '../../lib/toolbox.ts';
  import { toolboxHash } from '../../lib/toolbox-view.ts';
  import { TIER_LABELS, type Company } from './choices.ts';
  import PackEditor from './PackEditor.svelte';
  import { packs } from './packs.svelte.ts';

  const { game }: { game: BuiltinSlug } = $props();

  let editing = $state.raw<PackRow | 'new' | null>(null);
  let deleting = $state.raw<PackRow | null>(null);
  const company = $derived<Company>({
    parentalFilter: preferences.parentalFilter,
    hasMinors: isUnderAge(session.profile),
  });
  const rows = $derived(
    (packs.rows ?? []).filter(({ game_type, age_tier }) => game_type === game && isTierAllowed(age_tier, company)),
  );

  $effect(() => packs.connect());
  $effect(() => {
    if (session.myId) void packs.refresh();
  });

  async function remove(pack: PackRow) {
    await dropPack(db, pack.id, session.profile !== null);
    if (session.profile) void packs.refresh();
  }
</script>

<ToolHeader title="Packs de {PARTY[game].label}" area="fiesta">
  <a class="btn btn-quiet" href={toolboxHash({ name: 'party', game, roomId: null })}>Ir a jugar</a>
</ToolHeader>

{#if editing}
  {#key editing}
    <PackEditor {game} {company} pack={editing === 'new' ? null : editing} onclose={() => (editing = null)} />
  {/key}
{:else}
  <div class="grid max-w-3xl gap-4">
    <button type="button" class="btn justify-self-start" onclick={() => (editing = 'new')}>Crear o importar un pack</button>
    {#if packs.error}<p class="text-danger" role="alert">{packs.error}</p>{/if}
    {#if packs.rows !== null && rows.length === 0}
      <p>Todavía no hay packs propios. Crea uno con palabras vuestras: los sitios de siempre, la familia, las bromas del grupo.</p>
    {/if}
    <ul class="grid gap-3">
      {#each rows as pack (pack.id)}
        <li class="panel flex flex-wrap items-center gap-3">
          <div class="min-w-0 flex-1 basis-52">
            <h2 class="text-lg break-words">{pack.title}</h2>
            <p class="hint">
              {TIER_LABELS[pack.age_tier]}, {pack.words.length}
              {pack.words.length === 1 ? 'carta' : 'cartas'}{pack.owner_name ? `, de ${pack.owner_name}` : ''}{pack.state === 'to_save' && session.profile ? ', sin enviar' : ''}
            </p>
          </div>
          <button
            type="button"
            class="btn btn-quiet"
            aria-label="Exportar {pack.title}"
            onclick={() => downloadJson(`gamebox-${game}-${pack.id.slice(0, 8)}.json`, exportPack(pack))}
          >
            Exportar
          </button>
          {#if pack.is_mine}
            <button type="button" class="btn btn-quiet" aria-label="Editar {pack.title}" onclick={() => (editing = pack)}>Editar</button>
            <button type="button" class="btn btn-quiet" aria-label="Borrar {pack.title}" onclick={() => (deleting = pack)}>Borrar</button>
          {/if}
        </li>
      {/each}
    </ul>
  </div>
{/if}

{#if deleting}
  {const pack = $derived(deleting)}
  <ConfirmDialog
    title="¿Borrar «{pack.title}»?"
    body="Quien lo use contigo también dejará de verlo."
    confirmLabel="Borrar"
    onconfirm={() => remove(pack)}
    onclose={() => (deleting = null)}
  />
{/if}
