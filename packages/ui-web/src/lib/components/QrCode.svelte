<script lang="ts">
  import { encode } from 'uqr';

  const { text, label }: { text: string; label: string } = $props();

  /** Readers need this much white around it. */
  const MARGIN = 4;
  const code = $derived(encode(text, { ecc: 'M', border: MARGIN }));
  /** One stroke for each run of dark squares, not one for each square. */
  const path = $derived.by(() => {
    let strokes = '';
    for (const [y, row] of code.data.entries()) {
      for (let x = 0; x < row.length; x += 1) {
        if (!row[x]) continue;
        const from = x;
        while (row[x + 1]) x += 1;
        strokes += `M${from} ${y}h${x + 1 - from}v1H${from}z`;
      }
    }
    return strokes;
  });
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
