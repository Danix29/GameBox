<script lang="ts">
  import logoReversed from '../assets/powered-by-bgg-reversed.svg';
  import logo from '../assets/powered-by-bgg.svg';
  import { preferences } from '../preferences.svelte.ts';
</script>

<!-- Required by the BGG terms wherever their data shows. Official files: do not alter them. -->
<a class="inline-block justify-self-start" href="https://boardgamegeek.com" target="_blank" rel="noopener noreferrer">
  <img src={preferences.shownTheme === 'light' ? logo : logoReversed} alt="Powered by BGG" width="162" height="36" />
</a>
