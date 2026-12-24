<script lang="ts">
  import type { Group, GroupMemberCard } from '@gamebox/core';
  import { DISPLAY_NAME_MAX, type GroupRole } from '@gamebox/core/constants';
  import { Action } from '../../lib/action.svelte.ts';
  import * as api from '../../lib/api.ts';
  import ConfirmDialog from '../../lib/components/ConfirmDialog.svelte';
  import CopyCode from '../../lib/components/CopyCode.svelte';
  import { preferences } from '../../lib/preferences.svelte.ts';
  import { countLabel } from '../../lib/labels.ts';
  import { session } from '../../lib/session.svelte.ts';
  import { share } from '../../lib/share.ts';
  import { groupInvite } from './invite.ts';

  const ROLES: Record<GroupRole, string> = {
    owner: 'creó el grupo',
    admin: 'administra',
    member: 'miembro',
  };

  const { group, onchange }: { group: Group; onchange: () => Promise<void> } = $props();

  let members = $state.raw<GroupMemberCard[] | null>(null);
  let ghostName = $state('');
  let claim = $state.raw<{ name: string; code: string } | null>(null);
  let leaving = $state(false);
  let removing = $state.raw<GroupMemberCard | null>(null);
  const loading = new Action();
  const action = new Action();

  const myId = $derived(session.profile?.id ?? '');
  const isOwner = $derived(group.owner_id === myId);

  const reload = async () => {
    members = await api.listGroupMembers(group.id);
  };
  const load = () => loading.run(reload);
  void load();

  const removalNotice = (member: GroupMemberCard) => {
    if (member.is_my_ghost) {
      return 'Se borrará este perfil fantasma de todos los grupos. No se puede deshacer.';
    }
    return member.is_ghost
      ? 'Este perfil fantasma dejará de estar en el grupo.'
      : 'Dejará de ver este grupo. El código para invitar cambiará y el anterior no servirá.';
  };

  const describe = (member: GroupMemberCard) => {
    const kind = member.is_ghost ? 'Perfil fantasma' : `@${member.username}`;
    return preferences.uiMode === 'advanced' ? `${kind}, ${ROLES[member.role]}` : kind;
  };

  function addGhost(event: SubmitEvent) {
    event.preventDefault();
    void action.run(async () => {
      await api.createGhost(ghostName, group.id);
      ghostName = '';
      await reload();
    });
  }

  const invite = () =>
    void share({
      title: group.name,
      text: `Únete a «${group.name}» en GameBox con el código ${group.invite_code}.`,
      url: groupInvite(group.invite_code),
    });

  const showClaimCode = (ghost: GroupMemberCard) =>
    action.run(async () => {
      claim = { name: ghost.display_name, code: await api.createClaimCode(ghost.id) };
    });
</script>

<article class="panel grid gap-5" aria-labelledby="group-{group.id}">
  <div class="flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0">
      <h3 id="group-{group.id}" class="break-words">{group.name}</h3>
      {#if members}<p class="hint">{countLabel(members.length, 'persona', 'personas')}</p>{/if}
    </div>
    <button class="btn btn-quiet" onclick={() => (leaving = true)}>
      {isOwner ? 'Borrar grupo' : 'Salir del grupo'}
    </button>
  </div>

  <div class="grid gap-1">
    <p class="hint">Código para invitar</p>
    <div class="flex flex-wrap items-center gap-3">
      <CopyCode code={group.invite_code} label="Copiar código" />
      <button type="button" class="btn btn-quiet" onclick={invite}>Compartir invitación</button>
    </div>
  </div>

  {#if members === null}
    {#if loading.error}
      <p class="text-danger" role="alert">{loading.error}</p>
      <button class="btn btn-quiet justify-self-start" onclick={load}>Volver a intentarlo</button>
    {:else}
      <p class="text-muted" role="status">Cargando miembros…</p>
    {/if}
  {:else}
    <ul>
      {#each members as member (member.id)}
        <li class="member">
          <div class="min-w-0">
            <p class="truncate font-semibold">
              {member.display_name}{member.id === myId ? ' (tú)' : ''}
            </p>
            <p class="hint truncate">{describe(member)}</p>
          </div>
          {#if member.is_my_ghost}
            <button
              class="btn btn-quiet"
              disabled={action.busy}
              onclick={() => showClaimCode(member)}
            >
              Dar código
            </button>
          {/if}
          {#if member.is_my_ghost || (isOwner && member.id !== myId)}
            <button class="btn btn-quiet" onclick={() => (removing = member)}>Quitar</button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if claim}
    <div class="grid gap-1" role="status">
      <p>Pasa este código a {claim.name}. Sirve una vez y caduca en 7 días.</p>
      <CopyCode code={claim.code} label="Copiar código" />
    </div>
  {/if}

  <form class="grid gap-2" onsubmit={addGhost}>
    <label class="field" for="ghost-{group.id}">Añadir a alguien sin cuenta</label>
    <div class="flex gap-2">
      <input
        id="ghost-{group.id}"
        class="input"
        bind:value={ghostName}
        maxlength={DISPLAY_NAME_MAX}
        autocomplete="off"
        required
      />
      <button class="btn" disabled={action.busy}>Añadir</button>
    </div>
    <p class="hint">
      Creará un perfil fantasma que esa persona podrá reclamar cuando se registre.
    </p>
    {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
  </form>
</article>

{#if leaving}
  <ConfirmDialog
    title={isOwner ? `Borrar ${group.name}` : `Salir de ${group.name}`}
    body={isOwner
      ? 'El grupo desaparecerá para todos sus miembros. No se puede deshacer.'
      : 'Necesitarás el código de invitación para volver.'}
    confirmLabel={isOwner ? 'Borrar grupo' : 'Salir del grupo'}
    onconfirm={async () => {
      await (isOwner ? api.deleteGroup(group.id) : api.removeGroupMember(group.id, myId));
      await onchange();
    }}
    onclose={() => (leaving = false)}
  />
{/if}

{#each removing ? [removing] : [] as target (target.id)}
  <ConfirmDialog
    title="Quitar a {target.display_name}"
    body={removalNotice(target)}
    confirmLabel="Quitar"
    onconfirm={async () => {
      await (target.is_my_ghost
        ? api.deleteGhost(target.id)
        : api.removeGroupMember(group.id, target.id));
      claim = null;
      // The server rotates the invite code, so the group itself has to be read again.
      await Promise.all([reload(), onchange()]);
    }}
    onclose={() => (removing = null)}
  />
{/each}

<style>
  .member {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    padding-block: calc(var(--gap) * 0.75);
  }

  .member + .member {
    border-top: 1px solid var(--line);
  }

  .member > :first-child {
    flex: 1 1 9rem;
  }
</style>
