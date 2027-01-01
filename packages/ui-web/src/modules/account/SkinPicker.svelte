<script lang="ts">
  import { Action } from '../../lib/action.svelte.ts';
  import { UserError } from '../../lib/errors.ts';
  import { preferences } from '../../lib/preferences.svelte.ts';
  import { paperOf, SKINS, type Skin } from '../../lib/skins.ts';

  interface Sample {
    name: string;
    /** Three games of its library, and what is chosen in its menu. */
    tiles: readonly [string, string, string];
    mark: string;
  }
  const SAMPLES: Record<Skin, Sample> = {
    editorial: { name: 'Editorial', tiles: ['#6424e0', '#e9e0ff', '#b594ff'], mark: '#6424e0' },
    shelf: { name: 'Estantería', tiles: ['#5b1f24', '#1f3a4d', '#4d4416'], mark: '#9a7146' },
    hand: { name: 'Mano de cartas', tiles: ['#fff3f6', '#ffffff', '#fff3f6'], mark: '#ffc9d6' },
    billboard: { name: 'Cartelera', tiles: ['#0c8b9a', '#ffc247', '#ffffff'], mark: '#ffc247' },
    islands: { name: 'Archipiélago', tiles: ['#ffe6a8', '#ff6b4a', '#57b0ef'], mark: '#ffe6a8' },
    pieces: { name: 'Piezas', tiles: ['#d92b22', '#1f4be0', '#ffc81f'], mark: '#ffc81f' },
    glass: { name: 'Cristal', tiles: ['#fff1e4', '#ff9a8f', '#fff1e4'], mark: '#7a1f3d' },
    showcase: { name: 'Vitrina', tiles: ['#8f84ad', '#7a3df2', '#8f84ad'], mark: '#7a3df2' },
    riso: { name: 'Risografía', tiles: ['#1f2fd6', '#ff5c7a', '#1f2fd6'], mark: '#ff5c7a' },
    cartridge: { name: 'Cartucho', tiles: ['#ffd23f', '#b9b3cf', '#b9b3cf'], mark: '#b7f36b' },
    snack: { name: 'Merienda', tiles: ['#bdeedd', '#d9ceff', '#fff0b0'], mark: '#ff8fb6' },
  };

  const action = new Action();
  const choose = (skin: Skin) =>
    void action.run(async () => {
      try {
        await preferences.wear(skin);
      } catch (error) {
        console.warn('The skin could not be opened', error);
        throw new UserError('No se ha podido abrir este tema. Comprueba la conexión y vuelve a intentarlo.');
      }
    });
</script>

<fieldset class="grid gap-3" disabled={action.busy}>
  <legend class="mb-3"><h3>Tema</h3></legend>
  <div class="skins">
    {#each SKINS as skin (skin)}
      {const { name, tiles, mark } = $derived(SAMPLES[skin])}
      <label>
        <input type="radio" name="skin" class="sr-only" value={skin} checked={preferences.skin === skin} onchange={() => choose(skin)} />
        <span class="sample is-{skin}" aria-hidden="true" style:background={paperOf(skin, preferences.shownTheme).color}>
          {#each tiles as tile, index (index)}<span class="tile" style:background={tile}></span>{/each}
          <span class="menu" style:background={mark}></span>
        </span>
        <span class="name">{name}</span>
      </label>
    {/each}
  </div>
  <p class="hint">El tema se guarda en este dispositivo: cada uno puede tener el suyo.</p>
  {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
</fieldset>

<style>
  .skins {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(5.75rem, 1fr));
    gap: 0.875rem 0.75rem;
  }

  label {
    display: grid;
    align-content: start;
    gap: 0.375rem;
    text-align: center;
    cursor: pointer;
  }

  .name {
    font-size: 0.875rem;
    font-weight: 600;
    line-height: 1.2;
  }

  .sample {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 5.25rem;
    padding-bottom: 0.75rem;
    overflow: hidden;
    border-radius: 10px;
    box-shadow: inset 0 0 0 1px var(--edge);
  }

  input:checked + .sample {
    outline: 3px solid var(--accent-text);
    outline-offset: 3px;
  }

  input:focus-visible + .sample {
    outline: 3px dashed var(--ink);
    outline-offset: 3px;
  }

  input:checked ~ .name {
    color: var(--accent-text);
  }

  .tile {
    width: 1.25rem;
    height: 1.875rem;
  }

  .menu {
    position: absolute;
    inset: auto 1.75rem 0.5rem;
    height: 4px;
  }

  /* Boxes of three heights, on their board. */
  .is-shelf {
    align-items: flex-end;
    gap: 1px;
    padding-bottom: 0.875rem;
  }

  .is-shelf .tile {
    width: 0.8rem;
    height: 2.75rem;
  }

  .is-shelf .tile:nth-child(2) {
    height: 3.25rem;
  }

  .is-shelf .tile:nth-child(3) {
    height: 2.5rem;
    transform: rotate(-7deg);
    transform-origin: 0 100%;
    margin-left: 4px;
  }

  .is-shelf .menu {
    inset: auto 0 0.375rem;
    height: 0.5rem;
  }

  .is-hand .tile {
    width: 1.5rem;
    height: 2.25rem;
    margin-inline: -5px;
    border-radius: 3px;
    box-shadow: 0 0 0 1px #6d1330;
  }

  .is-hand .tile:nth-child(1) {
    transform: rotate(-14deg) translateY(3px);
  }

  .is-hand .tile:nth-child(2) {
    z-index: 1;
  }

  .is-hand .tile:nth-child(3) {
    transform: rotate(14deg) translateY(3px);
  }

  .is-billboard {
    align-items: flex-end;
    justify-content: flex-start;
    padding: 0 0.625rem 1.125rem;
  }

  .is-billboard .tile {
    width: 1.5rem;
    height: 0.3125rem;
  }

  .is-billboard .tile:first-child {
    position: absolute;
    inset: 0 0 2rem;
    width: auto;
    height: auto;
  }

  .is-islands .tile {
    width: 1.5rem;
    height: 1.75rem;
    margin-inline: -1px;
    clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%);
  }

  .is-islands .tile:nth-child(2) {
    transform: translateY(0.6rem);
  }

  .is-pieces {
    align-items: stretch;
    gap: 0;
    padding-bottom: 1.25rem;
  }

  .is-pieces .tile {
    flex: 1;
    height: auto;
  }

  .is-glass .tile {
    border-radius: 7px;
    box-shadow: 0 2px 6px rgb(90 20 40 / 0.35);
  }

  .is-showcase .tile {
    width: 1.5rem;
    height: 2rem;
    margin-inline: -4px;
    transform: perspective(60px) rotateY(38deg);
  }

  .is-showcase .tile:nth-child(2) {
    z-index: 1;
    width: 2rem;
    transform: none;
  }

  .is-showcase .tile:nth-child(3) {
    transform: perspective(60px) rotateY(-38deg);
  }

  .is-riso .tile {
    width: 1.75rem;
    height: 1.75rem;
    margin-inline: -6px;
    border-radius: 50%;
    mix-blend-mode: multiply;
  }

  :global([data-theme='oled']) .is-riso .tile {
    mix-blend-mode: screen;
  }

  .is-cartridge .tile {
    clip-path: polygon(0 0, 78% 0, 78% 14%, 100% 14%, 100% 100%, 0 100%);
  }

  .is-snack .tile {
    width: 1.375rem;
    height: 1.375rem;
    border-radius: 8px;
  }

  :is(.is-glass, .is-snack, .is-islands) .menu {
    border-radius: 2px;
  }
</style>
