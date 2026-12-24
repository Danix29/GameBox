<script lang="ts">
  import { share } from '../../lib/share.ts';
  import { personKey, type PersonRef } from '@gamebox/core/hangouts/expenses';
  import { BRING_ITEMS_MAX, type Hangouts } from '@gamebox/core/hangouts/plans';
  import ConfirmDialog from '../../lib/components/ConfirmDialog.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import type { HangoutStore } from './store.svelte.ts';
  import WhoAmINow from './WhoAmINow.svelte';

  const { store, crowd }: { store: HangoutStore; crowd: readonly PersonRef[] } = $props();

  type Row = Hangouts['lists'][number];
  // svelte-ignore state_referenced_locally
  let person = $state.raw<PersonRef>(store.isShared ? store.me : (crowd[0] ?? store.me));
  let title = $state('');
  let texts = $state<Record<string, string>>({});
  let deleting = $state.raw<Row | null>(null);
  const lists = $derived(store.value?.lists ?? []);

  /** What is usually missing, so that nobody starts from a blank page. */
  const TEMPLATES: readonly (readonly [string, readonly string[]])[] = [
    ['Noche de juegos', ['Juegos', 'Bebida', 'Hielo', 'Picoteo', 'Cena', 'Servilletas']],
    ['Fin de semana fuera', ['Juegos', 'Comida', 'Bebida', 'Altavoz', 'Botiquín', 'Papel de cocina']],
  ];

  async function useTemplate(name: string, items: readonly string[]) {
    const id = crypto.randomUUID();
    await store.change({ type: 'list', data: { id, title: name } });
    for (const text of items) await store.change({ type: 'item', list_id: id, data: { id: crypto.randomUUID(), text } });
  }

  const shareList = ({ title: name, items }: Row) =>
    void share({
      title: name,
      text: [name, ...items.map(({ text, assigned_to }) => `- ${text}: ${assigned_to?.name ?? 'sin nadie'}`)].join('\n'),
    });

  function createList(event: SubmitEvent) {
    event.preventDefault();
    if (title.trim() === '') return;
    void store.change({ type: 'list', data: { id: crypto.randomUUID(), title: title.trim() } });
    title = '';
  }
  function addItem(event: SubmitEvent, listId: string) {
    event.preventDefault();
    const text = texts[listId]?.trim() ?? '';
    if (text === '') return;
    void store.change({ type: 'item', list_id: listId, data: { id: crypto.randomUUID(), text } });
    texts[listId] = '';
  }
</script>

<div class="mb-4 flex flex-wrap items-end justify-between gap-4">
  <form class="flex min-w-0 flex-1 basis-72 items-end gap-2" onsubmit={createList}>
    <label class="field min-w-0 flex-1">Nueva lista<input class="input" bind:value={title} maxlength="80" placeholder="Cena del sábado" autocomplete="off" /></label>
    <button class="btn" disabled={title.trim() === ''}>Crear</button>
  </form>
  {#if !store.isShared && lists.length > 0}<WhoAmINow label="Se apunta" {crowd} current={person} onchange={(next) => (person = next)} />{/if}
</div>

{#if lists.length === 0}
  <p>Crea una lista, añade lo que hace falta y que cada persona se apunte a algo. O empieza con una hecha:</p>
  <div class="mt-3 flex flex-wrap gap-2">
    {#each TEMPLATES as [name, items] (name)}
      <button type="button" class="btn btn-quiet" onclick={() => void useTemplate(name, items)}>{name}</button>
    {/each}
  </div>
{/if}

<div class="grid gap-4 md:grid-cols-2 md:items-start">
  {#each lists as list (list.id)}
    {const missing = $derived(list.items.filter(({ assigned_to, is_done }) => assigned_to === null && !is_done).length)}
    <section class="panel grid gap-3" aria-label={list.title}>
      <div class="flex items-start justify-between gap-3">
        <h2 class="min-w-0 text-xl break-words">{list.title}</h2>
        {#if list.can_manage}<button type="button" class="btn btn-quiet px-3 text-sm" aria-label="Borrar la lista {list.title}" onclick={() => (deleting = list)}>Borrar</button>{/if}
      </div>
      {#if list.items.length > 0}
        <div class="flex flex-wrap items-center justify-between gap-3">
          <p class="hint" role="status">{missing === 0 ? 'Todo tiene quien lo traiga.' : missing === 1 ? 'Falta quien traiga 1 cosa.' : `Falta quien traiga ${missing} cosas.`}</p>
          <button type="button" class="btn btn-quiet px-3 text-sm" aria-label="Compartir la lista {list.title}" onclick={() => shareList(list)}>Compartir</button>
        </div>
      {/if}
      <ul class="grid gap-1">
        {#each list.items as item (item.id)}
          {const isMine = $derived(item.assigned_to !== null && personKey(item.assigned_to) === personKey(person))}
          <li class="flex items-center gap-2 border-t-2 border-line py-2">
            <label class="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                class="mt-0.5 size-5 flex-none"
                checked={item.is_done}
                onchange={(event) => void store.change({ type: 'done', id: item.id, is_done: event.currentTarget.checked }, person)}
              />
              <span class="min-w-0">
                <span class={['block break-words', { 'text-muted line-through': item.is_done }]}>{item.text}</span>
                <span class="hint block break-words">{item.assigned_to ? `Lo trae ${item.assigned_to.name}` : 'Sin nadie'}</span>
              </span>
            </label>
            {#if item.assigned_to === null || isMine}
              <button type="button" class={['btn px-3 text-sm', { 'btn-quiet': isMine }]} aria-label="{isMine ? 'No traer' : 'Traer'} {item.text}" onclick={() => void store.change({ type: 'assign', id: item.id, is_mine: !isMine }, person)}>
                {isMine ? 'Dejarlo' : 'Lo traigo'}
              </button>
            {/if}
            {#if list.can_manage}
              <button type="button" class="btn btn-quiet px-3" aria-label="Quitar {item.text}" onclick={() => void store.change({ type: 'delete', kind: 'item', id: item.id })}><Icon name="close" size={14} /></button>
            {/if}
          </li>
        {/each}
      </ul>
      <form class="flex gap-2" onsubmit={(event) => addItem(event, list.id)}>
        <input class="input" bind:value={texts[list.id]} maxlength="80" placeholder="Hielo, patatas, la baraja" aria-label="Añadir a {list.title}" autocomplete="off" disabled={list.items.length >= BRING_ITEMS_MAX} />
        <button class="btn btn-quiet" disabled={!texts[list.id]?.trim() || list.items.length >= BRING_ITEMS_MAX}>Añadir</button>
      </form>
    </section>
  {/each}
</div>

{#if deleting}
  {const { id, title: name } = $derived(deleting)}
  <ConfirmDialog
    title="¿Borrar «{name}»?"
    body="Se borra para todo el mundo con lo que cada uno iba a traer."
    confirmLabel="Borrar"
    onconfirm={() => store.change({ type: 'delete', kind: 'list', id })}
    onclose={() => (deleting = null)}
  />
{/if}
