<script lang="ts">
  import { Action } from '../action.svelte.ts';
  import { activity } from '../activity.svelte.ts';
  import { db } from '../db.ts';
  import { listenToInbox } from '../inbox-channel.ts';
  import { librarySync } from '../library-sync.svelte.ts';
  import { noticeHash } from '../notice-link.ts';
  import { whenLabel } from '../labels.ts';
  import { markRead } from '../plays-api.ts';
  import Celebration from './Celebration.svelte';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';

  const { profileId }: { profileId: string } = $props();

  const BADGE_MAX = 9;

  let isOpen = $state(false);
  const reading = new Action();
  const unread = $derived(activity.notices.filter(({ read_at }) => read_at === null).length);
  const won = $derived(
    activity.achievements.filter(({ id }) => librarySync.unlocked.includes(id)),
  );

  $effect(() => activity.connectNotices());
  // Their names are only needed to celebrate them.
  $effect(() => (librarySync.unlocked.length > 0 ? activity.connect() : undefined));
  // On the icon of the installed app, where the system allows it.
  $effect(() => {
    if (!('setAppBadge' in navigator)) return;
    navigator.setAppBadge(unread).catch(() => undefined);
    return () => void navigator.clearAppBadge().catch(() => undefined);
  });
  $effect(() => listenToInbox(profileId, () => void librarySync.request(), () => void librarySync.onconnected()));

  /** On the server first, so that the other devices know too. */
  const read = (ids: string[] | null) =>
    reading.run(async () => {
      await markRead(ids);
      const read_at = new Date().toISOString();
      const unreadIds = activity.notices.filter(({ id, read_at: at }) => at === null && (ids?.includes(id) ?? true));
      await db.notification_inbox.bulkUpdate(unreadIds.map(({ id }) => ({ key: id, changes: { read_at } })));
    });

  function open(id: string, isUnread: boolean) {
    isOpen = false;
    if (isUnread) void read([id]);
  }
</script>

<button
  type="button"
  class="bell"
  aria-label={unread === 0 ? 'Avisos' : `Avisos, ${unread} sin leer`}
  aria-haspopup="dialog"
  onclick={() => (isOpen = true)}
>
  <Icon name="bell" />
  {#if unread > 0}
    <span class="badge" aria-hidden="true">{unread > BADGE_MAX ? `${BADGE_MAX}+` : unread}</span>
  {/if}
</button>

{#if won.length > 0 && !isOpen}
  <Celebration achievements={won} onclose={() => (librarySync.unlocked = [])} />
{/if}

{#if isOpen}
  <Modal title="Avisos" onclose={() => (isOpen = false)}>
    <div class="grid gap-3">
      {#if reading.error}<p class="text-danger" role="alert">{reading.error}</p>{/if}
      {#if activity.notices.length === 0}
        <p>
          Aquí verás las solicitudes de amistad, los préstamos, las salas de Tinder y los logros que
          consigas.
        </p>
      {:else}
        <button
          type="button"
          class="btn btn-quiet justify-self-start"
          disabled={unread === 0 || reading.busy}
          onclick={() => void read(null)}
        >
          Marcar todo como leído
        </button>
        <ul class="grid gap-2">
          {#each activity.notices as notice (notice.id)}
            <li>
              <a
                class={['notice', { unread: notice.read_at === null }]}
                href={noticeHash(notice)}
                onclick={() => open(notice.id, notice.read_at === null)}
              >
                <span class="font-semibold break-words">
                  {notice.title}{#if notice.read_at === null}<span class="sr-only"> (sin leer)</span>{/if}
                </span>
                <span class="break-words">{notice.body}</span>
                <span class="hint">{whenLabel(new Date(notice.created_at), new Date())}</span>
              </a>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  </Modal>
{/if}

<style>
  .bell {
    position: relative;
    display: grid;
    place-items: center;
    width: 2.75rem;
    height: 2.75rem;
    color: var(--ink);
    cursor: pointer;
  }

  .badge {
    position: absolute;
    top: 0;
    right: 0;
    min-width: 1.5rem;
    padding-inline: 0.3rem;
    border: 2px solid var(--ground);
    border-radius: var(--radius);
    background: var(--accent);
    color: var(--on-accent);
    font-size: 0.75rem;
    font-weight: 700;
    line-height: 1.25rem;
    text-align: center;
  }

  .notice {
    display: grid;
    gap: 0.125rem;
    padding: 0.625rem 0.875rem;
    border: 1px solid var(--line);
    border-radius: var(--radius);
  }

  .unread {
    border-color: var(--accent-text);
  }
</style>
