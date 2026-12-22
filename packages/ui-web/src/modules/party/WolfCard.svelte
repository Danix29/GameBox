<script lang="ts">
  import type { Secret } from '@gamebox/core/party/secrets';
  import { ROLES } from './roles.ts';

  const { secret, nameOf }: { secret: Secret | null; nameOf: (id: string) => string } = $props();
</script>

{#if secret?.game === 'hombres_lobo' && secret.role !== 'narrator'}
  <span class="font-semibold">Eres</span>
  <strong class="font-display text-4xl leading-tight">{ROLES[secret.role].name}</strong>
  <span>{ROLES[secret.role].does}</span>
  {#if secret.partners.length > 0}<span>Con {secret.partners.map(nameOf).join(' y ')}</span>{/if}
{:else}
  <span class="font-display text-xl">En esta partida miras. Entrarás en la siguiente.</span>
{/if}
