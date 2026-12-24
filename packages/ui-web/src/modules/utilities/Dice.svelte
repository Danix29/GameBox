<script lang="ts">
  import {
    DICE_COUNT_MAX,
    DICE_MODIFIER_MAX,
    diceRange,
    DICE_SIDES,
    diceSpecSchema,
    formatDice,
    parseDice,
    ROLL_MODES,
    summarizeRolls,
    rollDice,
    type DiceRoll,
    type DiceSpec,
    type RollMode,
  } from '@gamebox/core/table/dice';
  import Chip from '../../lib/components/Chip.svelte';
  import { effects } from '../../lib/effects.svelte.ts';
  import { recall, remember } from '../../lib/remember.ts';
  import { DICE } from './dice.ts';
  import Die from './Die.svelte';
  import Stepper from '../../lib/components/Stepper.svelte';
  import ToolShell from './ToolShell.svelte';
  import { formatNumber } from '../../lib/formats.ts';
  import { share } from '../../lib/share.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';

  const MODES: Readonly<Record<RollMode, string>> = { normal: 'Normal', advantage: 'Ventaja', disadvantage: 'Desventaja' };
  const DICE_SHOWN = 24;
  const USUAL = ['1d20', '2d6', '1d6', '4d6', '1d100'];

  const { roomId }: { roomId: string | null } = $props();

  let spec = $state.raw<DiceSpec>(recall('dice', diceSpecSchema, { count: 2, sides: 6, modifier: 0 }));
  let mode = $state<RollMode>('normal');
  let text = $state('');
  const typed = $derived(text.trim() === '' ? null : parseDice(text));
  const isWrong = $derived(text.trim() !== '' && typed === null);
  const current = $derived(typed ?? spec);

  /** What a table of role-playing shouts about. */
  function verdict({ sides, kept }: DiceRoll): string {
    if (sides !== 20 || kept.length !== 1) return '';
    return kept[0] === 20 ? '¡Crítico!' : kept[0] === 1 ? '¡Pifia!' : '';
  }

  const COIN = 2;
  const isCoins = ({ sides, modifier }: DiceSpec) => sides === COIN && modifier === 0;
  const nameOf = (dice: DiceSpec) => (isCoins(dice) ? (dice.count === 1 ? 'una moneda' : `${dice.count} monedas`) : formatDice(dice));
  /** What is said aloud: the sum, or the side of the coin. */
  function headline(roll: DiceRoll): string {
    if (!isCoins(roll)) return String(roll.total);
    const heads = roll.kept.filter((value) => value === 1).length;
    if (roll.count === 1) return heads === 1 ? 'Cara' : 'Cruz';
    return `${heads} de ${roll.count} caras`;
  }
  const expected = $derived.by(() => {
    if (isCoins(current)) return '';
    const { min, max, average } = diceRange(current);
    return min === max ? '' : `Sale entre ${formatNumber(min)} y ${formatNumber(max)}. Lo normal es ${formatNumber(average, 'rounded')}.`;
  });

  const shareRoll = (roll: DiceRoll) =>
    void share({ title: 'Dados', text: `${roll.by ? `${roll.by}: ` : ''}${nameOf(roll)}, ${headline(roll)}. ${verdict(roll)}`.trim() });

  function describe(roll: DiceRoll): string {
    if (isCoins(roll)) return roll.count === 1 ? '' : roll.kept.map((value) => (value === 1 ? 'cara' : 'cruz')).join(', ');
    const values = roll.kept.join(' + ');
    const modifier = roll.modifier === 0 ? '' : roll.modifier > 0 ? ` + ${roll.modifier}` : ` − ${-roll.modifier}`;
    const dropped = roll.dropped.length > 0 ? `, descartado ${roll.dropped.join(' + ')}` : '';
    return `${values}${modifier}${dropped}`;
  }
</script>

<ToolShell title="Dados" tool="dados" game="dice" {roomId} logic={DICE} seed={() => ({ rolls: [] })}>
  {#snippet children(board, { me })}
    <div class="layout">
      <section class="tray" aria-live="polite" aria-label="Última tirada">
        {#key board.state.rolls[0]}
          {#if board.state.rolls[0]}
            {@render result(board.state.rolls[0])}
          {:else}
            <p class="text-xl">Elige los dados y tira.</p>
          {/if}
        {/key}
      </section>

      <section class="panel grid content-start gap-5" aria-label="Qué dados">
        <div class="flex flex-wrap gap-2" role="group" aria-label="Tiradas habituales">
          {#each USUAL as usual (usual)}
            <Chip pressed={formatDice(current) === formatDice(parseDice(usual) ?? current)} onclick={() => ((spec = parseDice(usual) ?? spec), (text = ''))}>{usual}</Chip>
          {/each}
        </div>
        <div class="flex flex-wrap gap-2" role="group" aria-label="Tipo de dado">
          {#each DICE_SIDES as sides (sides)}
            <Chip pressed={current.sides === sides} onclick={() => ((spec = { ...current, sides, ...(sides === COIN && { modifier: 0 }) }), (text = ''))}>{sides === COIN ? 'Moneda' : `d${sides}`}</Chip>
          {/each}
        </div>
        <div class="flex flex-wrap gap-x-6 gap-y-4">
          <Stepper label="Cuántos" value={current.count} min={1} max={DICE_COUNT_MAX} onchange={(count) => ((spec = { ...current, count }), (text = ''))} />
          <Stepper label="Sumar" value={current.modifier} min={-DICE_MODIFIER_MAX} max={DICE_MODIFIER_MAX} onchange={(modifier) => ((spec = { ...current, modifier }), (text = ''))} />
        </div>
        <div class="flex flex-wrap gap-2" role="group" aria-label="Modo">
          {#each ROLL_MODES as option (option)}
            <Chip pressed={mode === option} onclick={() => (mode = option)}>{MODES[option]}</Chip>
          {/each}
        </div>
        <label class="field">
          O escríbela
          <input class="input" bind:value={text} placeholder="2d6+3" autocomplete="off" spellcheck="false" aria-invalid={isWrong} />
          {#if isWrong}<span class="text-sm text-danger">Usa la forma 2d6+3, con dados de 2, 3, 4, 6, 8, 10, 12, 20 o 100 caras.</span>{/if}
        </label>
        <button
          type="button"
          class="btn min-h-16 text-xl"
          disabled={isWrong}
          onclick={() => {
            board.play({ type: 'roll', roll: rollDice(current, mode, Math.random, me) });
            remember('dice', current);
            effects.play('roll');
          }}
        >
          Tirar {nameOf(current)}
        </button>
        {#if expected}<p class="hint -mt-3">{expected}</p>{/if}
      </section>

      {#if board.state.rolls.length > 1}
        {const stats = $derived(summarizeRolls(board.state.rolls, current))}
        <section class="panel" aria-labelledby="history-title">
          <div class="mb-2 flex items-center justify-between gap-3">
            <h2 id="history-title">Tiradas anteriores</h2>
            <button
              type="button"
              class="btn btn-quiet"
              onclick={() => {
                const before = board.state;
                board.play({ type: 'clear' });
                // In a room the rolls of the others would come back twice.
                if (roomId === null) toasts.show('Tiradas borradas.', { label: 'Deshacer', run: () => board.replace(before) });
              }}
            >
              Borrar
            </button>
          </div>
          {#if stats && stats.rolls > 1 && !isCoins(current)}
            <p class="hint mb-2">
              {formatDice(current)}, {stats.rolls} veces: media {formatNumber(stats.average, 'rounded')}, mejor {stats.best}, peor {stats.worst}.
            </p>
          {/if}
          <ol class="grid gap-1">
            {#each board.state.rolls.slice(1) as roll, index (index)}
              <li>
                <button type="button" class="past" onclick={() => ((spec = { count: roll.count, sides: roll.sides, modifier: roll.modifier }), (mode = roll.mode), (text = ''))}>
                  <strong class="text-xl tabular-nums">{headline(roll)}</strong>
                  <span class="hint min-w-0 break-words">{roll.by ? `${roll.by}: ` : ''}{nameOf(roll)}{describe(roll) ? ` (${describe(roll)})` : ''}</span>
                  <span class="sr-only">. Volver a usar estos dados</span>
                </button>
              </li>
            {/each}
          </ol>
        </section>
      {/if}
    </div>
  {/snippet}
</ToolShell>

{#snippet result(roll: DiceRoll)}
  <p class="font-semibold">{roll.by ? `${roll.by} tira ${nameOf(roll)}` : nameOf(roll)}{roll.mode === 'normal' ? '' : `, ${MODES[roll.mode].toLowerCase()}`}</p>
  <div class="flex flex-wrap justify-center gap-3" style:--die={roll.kept.length > 8 ? '2.75rem' : '4rem'}>
    {#each roll.kept.slice(0, DICE_SHOWN) as value, index (index)}<Die {value} sides={roll.sides} {index} />{/each}
    {#each roll.dropped.slice(0, DICE_SHOWN) as value, index (index)}<Die {value} sides={roll.sides} {index} isDropped />{/each}
  </div>
  <p class={['leading-none font-bold tabular-nums', isCoins(roll) ? 'text-4xl' : 'text-6xl']}>{headline(roll)}</p>
  {#if verdict(roll)}<p class="text-2xl font-bold">{verdict(roll)}</p>{/if}
  {#if describe(roll)}<p class="hint">{describe(roll)}</p>{/if}
  <button type="button" class="btn btn-quiet" onclick={() => shareRoll(roll)}>Compartir</button>
{/snippet}

<style>
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
  }

  .past {
    display: flex;
    align-items: baseline;
    gap: 0.75rem;
    width: 100%;
    min-height: 2.75rem;
    padding-block: 0.375rem;
    text-align: left;
    cursor: pointer;
  }

  .past strong {
    flex: none;
    min-width: 2.5rem;
  }

  /* The felt tray where dice are thrown. */
  .tray {
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 1rem;
    min-height: 17rem;
    padding: 1.25rem;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--surface);
    text-align: center;
    contain: paint;
  }

  :global([data-theme='oled']) .tray {
    background: #000000;
  }

  @media (min-width: 900px) {
    .layout {
      grid-template-columns: minmax(0, 1.2fr) minmax(20rem, 1fr);
      align-items: start;
    }
  }
</style>
