<script lang="ts">
  import { countLabel } from '../../lib/labels.ts';

  const { months }: { months: readonly { month: Date; plays: number }[] } = $props();

  const short = new Intl.DateTimeFormat('es', { month: 'narrow' });
  const long = new Intl.DateTimeFormat('es', { month: 'long', year: 'numeric' });
  const most = $derived(Math.max(1, ...months.map(({ plays }) => plays)));
</script>

<ol class="months" aria-label="Partidas de cada mes">
  {#each months as { month, plays } (month.getTime())}
    {const text = $derived(`${long.format(month)}: ${countLabel(plays, 'partida', 'partidas')}`)}
    <li title={text}>
      <span class="sr-only">{text}</span>
      <span class="well" aria-hidden="true">
        <span class="column" style:transform="scaleY({plays / most})"></span>
      </span>
      <span class="data text-sm font-semibold" aria-hidden="true">{plays || ''}</span>
      <span class="hint" aria-hidden="true">{short.format(month)}</span>
    </li>
  {/each}
</ol>

<style>
  .months {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 0.25rem;
  }

  li {
    display: grid;
    grid-template-rows: 5rem 1.25rem auto;
    justify-items: center;
  }

  .well {
    display: flex;
    align-items: flex-end;
    width: 100%;
    max-width: 1.5rem;
    border-bottom: 1px solid var(--edge);
  }

  .column {
    width: 100%;
    height: 100%;
    background: var(--data);
    transform-origin: bottom;
  }
</style>
