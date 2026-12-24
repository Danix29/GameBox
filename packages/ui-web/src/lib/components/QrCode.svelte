<script lang="ts">
  import { encode } from 'uqr';

  const { text, label }: { text: string; label: string } = $props();

  /** Readers need this much white around it. */
  const MARGIN = 4;
  const code = $derived(encode(text, { ecc: 'M', border: MARGIN }));
  const path = $derived(
    code.data
      .flatMap((row, y) => row.map((isDark, x) => (isDark ? `M${x} ${y}h1v1h-1z` : '')))
      .join(''),
  );
</script>

<!-- Black on white in both themes: many cameras do not read it the other way around. -->
<svg class="code" viewBox="0 0 {code.size} {code.size}" role="img" aria-label={label} shape-rendering="crispEdges">
  <rect width="100%" height="100%" fill="#ffffff" />
  <path d={path} fill="#000000" />
</svg>

<style>
  .code {
    display: block;
    width: min(100%, 22rem, 60dvh);
    margin-inline: auto;
    border-radius: var(--radius);
    forced-color-adjust: none;
  }
</style>
