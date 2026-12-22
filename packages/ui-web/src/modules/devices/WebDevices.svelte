<script lang="ts">
  const DOWNLOADS = 'https://github.com/Danix29/GameBox/releases/latest';
</script>

<section class="panel grid justify-items-start gap-4" aria-labelledby="web-title">
  <h2 id="web-title">Un navegador no puede ver tus juegos instalados</h2>
  <p>
    Para encontrarlos solos hace falta la aplicación de Android o la de Windows. En iPhone y iPad
    ninguna aplicación tiene permiso para hacerlo.
  </p>
  <a class="btn" href={DOWNLOADS} target="_blank" rel="noopener noreferrer">
    Descargar las aplicaciones
  </a>
</section>

<section class="panel grid justify-items-start gap-4" aria-labelledby="import-title">
  <h2 id="import-title">Desde aquí puedes importarlos</h2>
  <p>
    En la biblioteca, pulsa «Añadir juegos» para traer tu cuenta de Steam, un archivo de Playnite o
    cualquier CSV, o para escribirlos tú.
  </p>
  <a class="btn btn-quiet" href="#/biblioteca">Ir a la biblioteca</a>
</section>
