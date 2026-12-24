<script lang="ts">
  import {
    daysUntilDue,
    nextBorrowSteps,
    type BorrowRequest,
    type BorrowStatus,
  } from '@gamebox/core';
  import { formatDate } from '../../lib/formats.ts';
  import { Action } from '../../lib/action.svelte.ts';
  import Cover from '../../lib/components/Cover.svelte';
  import { librarySync } from '../../lib/library-sync.svelte.ts';
  import { moveBorrow } from '../../lib/plays-api.ts';
  import { inDays, toLocalInput } from '../../lib/dates.ts';
  import Chip from '../../lib/components/Chip.svelte';
  import { share } from '../../lib/share.ts';

  const STATUS: Record<BorrowStatus, string> = {
    requested: 'Pendiente de respuesta',
    approved: 'Aceptado, falta entregarlo',
    rejected: 'Rechazado',
    handed_over: 'Prestado',
    returned: 'Devuelto',
    cancelled: 'Cancelado',
  };
  const STEPS: Record<BorrowStatus, string> = {
    requested: '',
    approved: 'Aprobar',
    rejected: 'Rechazar',
    handed_over: 'Marcar como entregado',
    returned: 'Marcar como devuelto',
    cancelled: 'Cancelar',
  };

  const TERMS = [
    [7, 'Una semana'],
    [14, 'Dos semanas'],
    [30, 'Un mes'],
  ] as const;

  const { loan }: { loan: BorrowRequest } = $props();

  const moving = new Action();
  const today = toLocalInput(new Date()).slice(0, 10);
  // svelte-ignore state_referenced_locally
  let dueDate = $state(loan.due_date ?? '');

  const title = $derived(loan.game?.title ?? 'Un juego que no puedes ver');
  const steps = $derived(nextBorrowSteps(loan));
  const setsDate = $derived(steps.some((step) => step === 'approved' || step === 'handed_over'));
  const due = $derived.by(() => {
    if (loan.due_date === null) return '';
    const date = formatDate(`${loan.due_date}T12:00`, 'day');
    if (loan.status !== 'handed_over') return `Hasta el ${date}`;
    const days = daysUntilDue(loan.due_date, today);
    if (days < 0) return `Había que devolverlo el ${date}`;
    return days === 0 ? 'Hay que devolverlo hoy' : `Se devuelve el ${date}`;
  });
  const isLate = $derived(
    loan.status === 'handed_over' && loan.due_date !== null && daysUntilDue(loan.due_date, today) < 0,
  );

  /** Lent and handed over: a kind word usually brings it back. */
  const canRemind = $derived(loan.is_lender && loan.status === 'handed_over');
  const remind = () => {
    const date = loan.due_date && ` Quedamos en que volvía el ${formatDate(`${loan.due_date}T12:00`, 'day')}.`;
    void share({ title, text: `Hola, ${loan.requester_name}. ¿Me devuelves ${title} cuando puedas?${date ?? ''}` });
  };
  const dayIn = (days: number) => toLocalInput(inDays(days)).slice(0, 10);

  const move = (step: BorrowStatus) =>
    moving.run(async () => {
      const accepts = step === 'approved' || step === 'handed_over';
      await moveBorrow(loan.id, step, accepts && dueDate ? dueDate : null);
      await librarySync.request();
    });
</script>

<article class="panel grid grid-cols-[3.75rem_minmax(0,1fr)] gap-3.5">
  <div class="text-[0.5rem]">
    <Cover game={{ title, cover_url: loan.game?.cover_url ?? null }} />
  </div>
  <div class="grid min-w-0 content-start gap-2">
    <div>
      <h3 class="break-words">{title}</h3>
      <p>{loan.is_lender ? `Para ${loan.requester_name}` : `De ${loan.lender_name}`}</p>
      <p class="hint">{STATUS[loan.status]}</p>
      {#if due}<p class={['hint', { 'font-semibold text-danger': isLate }]}>{due}</p>{/if}
    </div>
    {#if loan.notes}<p class="text-sm break-words">«{loan.notes}»</p>{/if}
    {#if setsDate}
      <label class="field max-w-52">
        Fecha límite
        <input class="input" type="date" min={today} bind:value={dueDate} />
      </label>
      <div class="flex flex-wrap gap-2" role="group" aria-label="Fechas habituales">
        {#each TERMS as [days, label] (days)}
          <Chip pressed={dueDate === dayIn(days)} onclick={() => (dueDate = dueDate === dayIn(days) ? '' : dayIn(days))}>{label}</Chip>
        {/each}
      </div>
    {/if}
    {#if steps.length > 0}
      <div class="flex flex-wrap gap-2">
        {#each steps as step, index (step)}
          <button
            type="button"
            class={['btn', { 'btn-quiet': index > 0 || step === 'cancelled' }]}
            disabled={moving.busy}
            onclick={() => void move(step)}
          >
            {STEPS[step]}
          </button>
        {/each}
      </div>
    {/if}
    {#if canRemind}
      <button type="button" class="btn btn-quiet justify-self-start" onclick={remind}>Recordárselo</button>
    {/if}
    {#if moving.error}<p class="text-danger" role="alert">{moving.error}</p>{/if}
  </div>
</article>
