<script lang="ts">
  import type { LibraryItem } from '@gamebox/core';
  import { Action } from '../../lib/action.svelte.ts';
  import { db } from '../../lib/db.ts';
  import { deleteItem, saveItems } from '../../lib/library-db.ts';
  import { librarySync } from '../../lib/library-sync.svelte.ts';
  import { session } from '../../lib/session.svelte.ts';
  import { options, STATUSES, SUBSCRIPTIONS, TEXT_DEPENDENCY_LABELS, VISIBILITY_LABELS } from '../../lib/labels.ts';
  import { library } from '../../lib/library.svelte.ts';
  import { loadPeople, type Person } from '../../lib/people.ts';

  const { item, ondone }: { item: LibraryItem; ondone: () => void } = $props();

  // The parent remounts this form for each item, so a copy of the first value is enough.
  // svelte-ignore state_referenced_locally
  let draft = $state({ ...item });
  let people = $state.raw<Person[]>([]);
  let isRemoving = $state(false);
  const action = new Action();

  // Without connection the free text field still works.
  loadPeople(session.profile?.id ?? '').then((list) => (people = list), () => undefined);

  function save(event: SubmitEvent) {
    event.preventDefault();
    void action.run(async () => {
      const isLent = draft.status === 'lent_out';
      const text = (value: string | null) => value?.trim() || null;
      // A sync may have brought a newer version while the form was open.
      const latest = (await db.user_library_items.get(item.id)) ?? item;
      await saveItems(db, [
        {
          ...$state.snapshot(draft),
          client_updated_at: latest.client_updated_at,
          edition_language: text(draft.edition_language),
          notes: text(draft.notes),
          lent_to_profile_id: isLent ? draft.lent_to_profile_id : null,
          lent_to_name: isLent && !draft.lent_to_profile_id ? text(draft.lent_to_name) : null,
        },
      ]);
      void librarySync.request();
      ondone();
    });
  }

  const remove = () =>
    action.run(async () => {
      await deleteItem(db, item);
      void librarySync.request();
      ondone();
    });
</script>

<form class="grid grid-cols-1 gap-4" onsubmit={save}>
  <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
    <label class="field">
      Estado
      <select class="input" bind:value={draft.status}>
        {#each options(STATUSES) as [value, label] (value)}<option {value}>{label}</option>{/each}
      </select>
    </label>
    <label class="field">
      Plataforma
      <select class="input" bind:value={draft.platform_id}>
        {#each library.platforms as { id, name } (id)}<option value={id}>{name}</option>{/each}
      </select>
    </label>
    {#if draft.status === 'lent_out'}
      <label class="field">
        A quién se lo has dejado
        <select class="input" bind:value={draft.lent_to_profile_id}>
          <option value={null}>Otra persona</option>
          {#each people as { id, name } (id)}<option value={id}>{name}</option>{/each}
        </select>
      </label>
      {#if !draft.lent_to_profile_id}
        <label class="field">
          Su nombre
          <input class="input" bind:value={draft.lent_to_name} maxlength="60" autocomplete="off" />
        </label>
      {/if}
    {/if}
    {#if draft.status === 'subscription' || draft.status === 'family_shared' || draft.subscription_source}
      <label class="field">
        Suscripción
        <select class="input" bind:value={draft.subscription_source}>
          <option value={null}>Ninguna</option>
          {#each options(SUBSCRIPTIONS) as [value, label] (value)}<option {value}>{label}</option>{/each}
        </select>
      </label>
    {/if}
    {#if item.owner_user_id}
      <label class="field">
        Quién puede ver que lo tienes
        <select class="input" bind:value={draft.visibility}>
          {#each options(VISIBILITY_LABELS) as [value, label] (value)}<option {value}>{label}</option>{/each}
        </select>
      </label>
    {/if}
  </div>

  <label class="flex items-center gap-3 font-semibold">
    <input type="checkbox" class="size-5" bind:checked={draft.knows_rules} />
    {item.owner_user_id ? 'Me sé las reglas' : 'Alguien del grupo se sabe las reglas'}
  </label>

  <details>
    <summary class="w-fit cursor-pointer py-1 font-semibold">Más detalles</summary>
    <div class="grid grid-cols-1 gap-4 pt-3 sm:grid-cols-2">
      <label class="field">
        Idioma de tu edición
        <input class="input" bind:value={draft.edition_language} maxlength="40" autocomplete="off" />
      </label>
      <label class="field">
        Cuánto hay que leer
        <select class="input" bind:value={draft.text_dependency}>
          <option value={null}>No lo sé</option>
          {#each options(TEXT_DEPENDENCY_LABELS) as [value, label] (value)}<option {value}>{label}</option>{/each}
        </select>
      </label>
      <label class="field">
        Tu nota
        <select class="input" bind:value={draft.personal_rating}>
          <option value={null}>Sin nota</option>
          {#each [1, 2, 3, 4, 5] as value (value)}<option {value}>{value} de 5</option>{/each}
        </select>
      </label>
      <label class="field sm:col-span-2">
        Notas
        <textarea class="input py-2" rows="3" bind:value={draft.notes} maxlength="2000"></textarea>
        <span class="hint">
          {item.owner_user_id ? 'Solo las ves tú.' : 'Las ve todo el grupo.'}
        </span>
      </label>
    </div>
  </details>

  {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
  <div class="flex flex-wrap gap-3">
    <button class="btn" disabled={action.busy}>Guardar cambios</button>
    {#if isRemoving}
      <button type="button" class="btn btn-danger" disabled={action.busy} onclick={remove}>
        Sí, quitarlo
      </button>
      <button type="button" class="btn btn-quiet" onclick={() => (isRemoving = false)}>Cancelar</button>
    {:else}
      <button type="button" class="btn btn-quiet" onclick={() => (isRemoving = true)}>
        Quitar de la biblioteca
      </button>
    {/if}
  </div>
</form>
