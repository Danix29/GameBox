<script lang="ts">
  import type { AchievementTier } from '@gamebox/core';

  const {
    icon,
    tier,
    isLocked = false,
    size = 4,
  }: { icon: string; tier: AchievementTier; isLocked?: boolean; size?: number } = $props();
</script>

<!-- A cardboard token: the rim says the tier, which is always written next to it too. -->
<span class={['medal', tier, { locked: isLocked }]} style:width="{size}rem" style:font-size="{size / 2}rem" aria-hidden="true">
  <span>{icon}</span>
</span>

<style>
  .medal {
    --rim: #b0713c;
    display: grid;
    flex: none;
    place-items: center;
    align-self: start;
    aspect-ratio: 1;
    border: 0.3rem solid var(--rim);
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--rim) 24%, var(--surface));
    line-height: 1;
  }

  .silver {
    --rim: #8d99ab;
  }

  .gold {
    --rim: #e0a100;
  }

  .platinum {
    --rim: #2fa8a0;
  }

  .locked {
    border-style: dashed;
    background: none;
  }

  .locked span {
    opacity: 0.45;
    filter: grayscale(1);
  }
</style>
