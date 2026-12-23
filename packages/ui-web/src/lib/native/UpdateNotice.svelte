<script lang="ts">
  import { DEVICES } from '../routes.ts';

  const isOnDevices = () => location.hash.startsWith(`#${DEVICES.path}`);
  let isOpen = $state(true);
  let isHidden = $state(isOnDevices());
</script>

<svelte:window onhashchange={() => (isHidden = isOnDevices())} />

<!-- That page already has the update, with its button. -->
{#if isOpen && !isHidden}
  <div class="notice panel" role="status">
    <p class="font-semibold">Hay una versión nueva de GameBox.</p>
    <div class="flex flex-wrap gap-3">
      <a class="btn" href="#{DEVICES.path}" onclick={() => (isOpen = false)}>Ver</a>
      <button type="button" class="btn btn-quiet" onclick={() => (isOpen = false)}>Ahora no</button>
    </div>
  </div>
{/if}

<style>
  .notice {
    position: fixed;
    right: 1rem;
    /* Above the tab bar of the phone. */
    bottom: calc(6.5rem + var(--dock, 0px) + env(safe-area-inset-bottom));
    left: 1rem;
    z-index: 12;
    display: grid;
    gap: 0.75rem;
    max-width: 24rem;
    margin-inline: auto;
  }

  @media (min-width: 768px) {
    .notice {
      bottom: calc(1.5rem + var(--dock, 0px));
      left: auto;
    }
  }
</style>
