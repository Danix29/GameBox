<script lang="ts">
  import { ICONS, type IconName } from '../icons.ts';

  const { name, size = 24 }: { name: IconName; size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true">
  <path d={ICONS[name]} />
</svg>
