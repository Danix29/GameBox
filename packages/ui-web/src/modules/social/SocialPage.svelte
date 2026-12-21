<script lang="ts">
  import FriendsPanel from './FriendsPanel.svelte';
  import GroupsPanel from './GroupsPanel.svelte';
</script>

<h1>Grupos y amigos</h1>
<div class="mt-6 grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
  <GroupsPanel />
  <FriendsPanel />
</div>
