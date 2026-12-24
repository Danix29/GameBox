<script lang="ts">
  import { countLabel } from '../../lib/labels.ts';
  import { share } from '../../lib/share.ts';
  import Icon from '../../lib/components/Icon.svelte';
  import { personKey, type PersonRef } from '@gamebox/core/hangouts/expenses';
  import { countPoll, POLL_OPTIONS_MAX, POLL_TOPICS, pollSchema, toggleVote, type Hangouts, type Poll } from '@gamebox/core/hangouts/plans';
  import { Action } from '../../lib/action.svelte.ts';
  import Chip from '../../lib/components/Chip.svelte';
  import ConfirmDialog from '../../lib/components/ConfirmDialog.svelte';
  import Modal from '../../lib/components/Modal.svelte';
  import Switch from '../../lib/components/Switch.svelte';
  import { UserError } from '../../lib/errors.ts';
  import type { HangoutStore } from './store.svelte.ts';
  import WhoAmINow from './WhoAmINow.svelte';
  import { nextWeekend } from '../../lib/dates.ts';
  import { joinWords } from '../../lib/formats.ts';

  const { store, crowd }: { store: HangoutStore; crowd: readonly PersonRef[] } = $props();

  type Row = Hangouts['polls'][number];
  const TOPICS: Readonly<Record<Poll['topic'], { label: string; question: string; options: string[] }>> = {
    date: { label: 'Fecha', question: '¿Qué día quedamos?', options: nextWeekend(new Date()) },
    food: { label: 'Comida', question: '¿Qué cenamos?', options: ['Pizza', 'Hamburguesas', 'Sushi'] },
    place: { label: 'Sitio', question: '¿Dónde quedamos?', options: ['', ''] },
    other: { label: 'Otra cosa', question: '', options: ['', ''] },
  };

  // svelte-ignore state_referenced_locally
  let voter = $state.raw<PersonRef>(store.isShared ? store.me : (crowd[0] ?? store.me));
  let draft = $state<{ topic: Poll['topic']; question: string; options: string[]; isMultiple: boolean } | null>(null);
  let deleting = $state.raw<Row | null>(null);
  const saving = new Action();
  const polls = $derived(store.value?.polls ?? []);
  const votesOf = (poll: Row) => poll.votes.find((vote) => personKey(vote.voter) === personKey(voter))?.option_ids ?? [];

  /** Only of those who are known: in a group, its members. */
  const absent = (poll: Row) => {
    const voted = new Set(poll.votes.map(({ voter: person }) => personKey(person)));
    return crowd.filter((person) => !voted.has(personKey(person))).map(({ name }) => name);
  };
  const remind = (poll: Row) =>
    void share({ title: poll.question, text: `${poll.question} Falta tu voto en GameBox: ${joinWords(absent(poll))}.` });

  const isDirty = $derived(
    draft !== null && (draft.question !== TOPICS[draft.topic].question || draft.options.join('|') !== TOPICS[draft.topic].options.join('|')),
  );

  const shareResult = (poll: Row) =>
    void share({
      title: poll.question,
      text: [
        poll.question,
        ...countPoll(poll).map(({ option, count, isWinner }) => `- ${option.text}: ${countLabel(count, 'voto', 'votos')}${isWinner ? ' (va ganando)' : ''}`),
      ].join('\n'),
    });

  const begin = (topic: Poll['topic']) =>
    (draft = { topic, question: TOPICS[topic].question, options: [...TOPICS[topic].options], isMultiple: topic === 'date' });

  const create = (event: SubmitEvent) => {
    event.preventDefault();
    void saving.run(async () => {
      if (!draft) return;
      const texts = [...new Set(draft.options.map((text) => text.trim()).filter((text) => text !== ''))];
      const data = pollSchema.omit({ votes: true, closed_at: true }).safeParse({
        id: crypto.randomUUID(),
        question: draft.question,
        topic: draft.topic,
        options: texts.map((text, index) => ({ id: `o${index + 1}`, text })),
        is_multiple: draft.isMultiple,
      }).data;
      if (!data) throw new UserError('Escribe la pregunta y al menos dos opciones distintas.');
      await store.change({ type: 'poll', data });
      draft = null;
    });
  };
</script>

<div class="mb-4 flex flex-wrap items-end justify-between gap-4">
  <button type="button" class="btn" onclick={() => begin('date')}>Nueva votación</button>
  {#if !store.isShared && polls.length > 0}<WhoAmINow label="Vota" {crowd} current={voter} onchange={(person) => (voter = person)} />{/if}
</div>

{#if polls.length === 0}<p>¿Viernes o sábado? ¿Pizza o sushi? Pregunta y que decida la mayoría.</p>{/if}

<div class="grid gap-4 md:grid-cols-2 md:items-start">
  {#each polls as poll (poll.id)}
    {const mine = $derived(votesOf(poll))}
    <section class="panel grid gap-3" aria-label={poll.question}>
      <h2 class="text-xl break-words">{poll.question}</h2>
      <p class="hint">
        {TOPICS[poll.topic].label}. {poll.closed_at ? 'Cerrada' : poll.is_multiple ? 'Puedes elegir varias' : 'Elige una'}.
        {poll.votes.length === 1 ? 'Ha votado 1 persona' : `Han votado ${poll.votes.length} personas`}
      </p>
      {#if poll.closed_at === null && poll.votes.length > 0 && absent(poll).length > 0}
        <p class="hint">Falta por votar {joinWords(absent(poll))}.</p>
      {/if}
      <ul class="grid gap-2">
        {#each countPoll(poll) as { option, count, names, isWinner } (option.id)}
          <li>
            <button
              type="button"
              class={['option', { 'is-winner': isWinner }]}
              aria-pressed={mine.includes(option.id)}
              disabled={poll.closed_at !== null}
              onclick={() => void store.change({ type: 'vote', id: poll.id, option_ids: toggleVote(mine, option.id, poll.is_multiple) }, voter)}
            >
              <span class="fill" style:transform="scaleX({poll.votes.length === 0 ? 0 : count / poll.votes.length})" aria-hidden="true"></span>
              <span class="relative min-w-0 flex-1 text-left break-words">
                <span class="font-semibold">{option.text}{mine.includes(option.id) ? ' ✓' : ''}</span>
                {#if names.length > 0}<span class="block text-sm">{names.join(', ')}</span>{/if}
              </span>
              <strong class="relative text-xl tabular-nums">{count}</strong>
            </button>
          </li>
        {/each}
      </ul>
      <div class="flex flex-wrap gap-2">
        {#if poll.votes.length > 0}
          <button type="button" class="btn btn-quiet" aria-label="Compartir el resultado de {poll.question}" onclick={() => shareResult(poll)}>Compartir</button>
        {/if}
        {#if poll.closed_at === null && store.isShared && absent(poll).length > 0}
          <button type="button" class="btn btn-quiet" onclick={() => remind(poll)}>Avisar a quien falta</button>
        {/if}
        {#if poll.can_manage}
          <button type="button" class="btn btn-quiet" onclick={() => void store.change({ type: 'close_poll', id: poll.id, is_closed: poll.closed_at === null })}>
            {poll.closed_at ? 'Volver a abrir' : 'Cerrar votación'}
          </button>
          <button type="button" class="btn btn-quiet" aria-label="Borrar {poll.question}" onclick={() => (deleting = poll)}>Borrar</button>
        {/if}
      </div>
    </section>
  {/each}
</div>

{#if draft}
  <Modal title="Nueva votación" {isDirty} onclose={() => (draft = null)}>
    <form class="grid gap-5" onsubmit={create}>
      <div class="flex flex-wrap gap-2" role="group" aria-label="Tema">
        {#each POLL_TOPICS as topic (topic)}<Chip pressed={draft.topic === topic} onclick={() => begin(topic)}>{TOPICS[topic].label}</Chip>{/each}
      </div>
      <label class="field">Pregunta<input class="input" bind:value={draft.question} maxlength="120" autocomplete="off" required /></label>
      <fieldset class="grid gap-2">
        <legend class="mb-2 font-semibold">Opciones</legend>
        {#each { length: draft.options.length }, index (index)}
          <div class="flex gap-2">
            <input class="input" bind:value={draft.options[index]} maxlength="80" aria-label="Opción {index + 1}" autocomplete="off" />
            {#if draft.options.length > 2}
              <button type="button" class="btn btn-quiet px-3" aria-label="Quitar la opción {index + 1}" onclick={() => draft?.options.splice(index, 1)}><Icon name="close" size={14} /></button>
            {/if}
          </div>
        {/each}
        <button type="button" class="btn btn-quiet justify-self-start" disabled={draft.options.length >= POLL_OPTIONS_MAX} onclick={() => draft?.options.push('')}>Añadir opción</button>
      </fieldset>
      <Switch label="Se pueden elegir varias" checked={draft.isMultiple} onchange={(checked) => draft && (draft.isMultiple = checked)} />
      {#if saving.error}<p class="text-danger" role="alert">{saving.error}</p>{/if}
      <button class="btn justify-self-start" disabled={saving.busy}>Crear votación</button>
    </form>
  </Modal>
{/if}
{#if deleting}
  {const { id, question } = $derived(deleting)}
  <ConfirmDialog
    title="¿Borrar esta votación?"
    body={question}
    confirmLabel="Borrar"
    onconfirm={() => store.change({ type: 'delete', kind: 'poll', id })}
    onclose={() => (deleting = null)}
  />
{/if}

<style>
  .option {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    width: 100%;
    min-height: 3rem;
    overflow: hidden;
    padding: 0.5rem 0.875rem;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--surface);
    cursor: pointer;
  }

  .option:disabled {
    cursor: default;
  }

  .option[aria-pressed='true'] {
    border-color: var(--accent-text);
  }

  .fill {
    position: absolute;
    inset: 0;
    background: var(--soft);
    transform-origin: left;
    transition: transform 260ms ease-out;
  }

  .is-winner .fill {
    background: color-mix(in srgb, var(--accent) 45%, transparent);
  }
</style>
