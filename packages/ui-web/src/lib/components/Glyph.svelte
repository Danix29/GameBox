<script lang="ts">
  import { GLYPHS, type GlyphName } from '../glyphs.ts';

  const { name, size = 24 }: { name: GlyphName; size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true">
  <path d={GLYPHS[name]} />
</svg>
