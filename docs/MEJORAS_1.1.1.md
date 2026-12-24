# Mejoras de la versión 1.1.1

103 optimizaciones. La numeración sigue la de [MEJORAS_1.1.0.md](MEJORAS_1.1.0.md). Ninguna cambia lo que se ve: 22 pantallas comparadas píxel a píxel con la 1.1.0, en móvil y en escritorio, sin diferencias de estilo.

## Medido

Biblioteca de 600 juegos y 600 partidas, procesador frenado 4 veces, seis aperturas alternas de cada versión.

| Al abrir | 1.1.0 | 1.1.1 |
| --- | --- | --- |
| Primera carátula | 2,41 s | 1,21 s |
| Trabajo del procesador | 3,13 s | 1,47 s |
| JavaScript ejecutándose | 1,41 s | 0,53 s |
| JavaScript descargado | 204 KB | 174 KB |
| Peticiones | 53 | 48 |
| Memoria | 7,4 MB | 5,9 MB |
| Elementos en pantalla | 2024 | 1371 |

Tras recorrer todas las secciones: 7,3 MB en vez de 8,6 y 2933 elementos en vez de 4218. El resto de cambios de sección tarda parecido: las diferencias entran en el ruido de la medida.

## Dependencias

`@supabase/supabase-js` se sustituye por las piezas suyas que se usan: `auth-js`, `postgrest-js`, `realtime-js` y `storage-js` (MIT, del mismo equipo).

## Al abrir

215. La parte de Supabase que se descarga baja de 56,2 a 27,8 KB: solo la sesión y las consultas.
216. El tiempo real se descarga al entrar en una sala o un grupo.
217. El almacenamiento de portadas se descarga cuando hay una portada propia que subir o enseñar.
218. Fuera el cliente de funciones de Supabase, que no se usaba.
219. Fuera el inicio de sesión con passkeys, que GameBox no ofrece.
220. Fuera el inicio de sesión con carteras de criptomonedas.
221. La validación de datos usa `zod/mini`: de 25,3 a 11,7 KB.
222. La base local usa la compilación moderna de Dexie.
223. Biblioteca, Recomendador, Tinder y Partidas se descargan a la vez que el perfil, no después.
224. La conexión con el servidor se abre mientras llega el código.
225. La letra principal se pide con la página, no al leer los estilos.
226. Las fuentes ya no declaran el alfabeto vietnamita.
227. Los estilos compartidos van en un archivo en vez de uno por componente.
228. «De mis amigos» se descarga al abrir su pestaña.
229. El canal de avisos se abre cuando el navegador está libre.
230. La biblioteca se pinta una vez al abrir, no dos.

## Datos en el dispositivo

231. La caché interna de Dexie, que duplicaba en memoria lo leído, está apagada.
232. Al sincronizar se leen de una vez las filas que cambian, no una a una.
233. Una respuesta sin cambios no toca la base local.
234. Los cambios se aplican sin recorrer la tabla con un cursor.
235. La cola de envíos se lee de una vez.
236. Sustituir una tabla por otra igual no escribe nada.
237. Los paquetes de palabras escriben solo los que cambian.
238. Los paquetes por subir se buscan en la base, sin leerlos todos.
239. Las quedadas leen solo el lote que van a enviar.
240. Un historial sin novedades no abre una transacción.
241. Partidas y participantes se guardan a la vez.
242. Con la cola vacía, la sincronización hace una cuenta y termina.
243. La importación encuentra las fichas por índice.
244. Lo que llega de la red se enseña sin esperar a que se guarde la copia.
245. Las bibliotecas de amigos tampoco esperan a su copia.
246. Las bibliotecas de varias personas se piden a la vez.
247. La campana vigila una tabla en vez de seis.
248. Marcar avisos como leídos es una sola escritura.

## Lo que no se ve no se construye

249. Los filtros de la Biblioteca: 104 elementos y 80 opciones menos al abrir.
250. Los detalles de cada resultado del Recomendador.
251. Las notas de esos resultados.
252. El juego cruzado de una ficha.
253. Las dos secciones avanzadas del editor de juegos.
254. Los datos opcionales de una copia.
255. El desglose de gastos.
256. El repaso de las palabras secretas.
257. Los atajos de teclado.
258. Los juegos ya conocidos al buscar en el dispositivo.
259. La tabla de cada gráfico de Elo.
260. «Más filtros» al crear una sala de Tinder.
261. «Más filtros» al proponer un cambio en la sala.
262. Las salas terminadas.
263. Los préstamos terminados.
264. «Quién es quién» en Hombres lobo.
265. Las personas bloqueadas.
266. El formulario para reclamar un perfil.
267. Los grupos se piden al abrir su pestaña o al añadir un juego, no siempre.

## Cálculo

268. Votar en Tinder ya no recalcula la recomendación de toda la baraja.
269. Una sala que llega igual no vuelve a pintar nada.
270. Cambiar un filtro del Recomendador ya no repasa el historial ni reúne otra vez los candidatos.
271. La fecha de cada partida se interpreta una vez para filtros, gráficos y meses.
272. La ficha de un juego en el historial busca sus partidas una vez.
273. La biblioteca se ordena por su clave, sin reglas de idioma que no hacen falta.
274. Lo mismo al elegir expansión en el editor.
275. Lo mismo al revisar lo encontrado en el dispositivo.
276. El comparador de nombres en español se crea con la primera lista que lo usa.
277. Los números sencillos se escriben sin formateador.
278. Los formatos de fecha y de listas se crean al usarlos.
279. Filtrar la biblioteca no crea listas por cada juego.
280. Los préstamos comparan fechas sin interpretarlas.
281. Saber si un juego está prestado es inmediato, sin recorrer la lista.
282. Las cartas repetidas de un paquete se detectan en una pasada.
283. Los puestos de una partida se ordenan una vez.
284. Cada tarjeta del historial describe a cada persona una vez.
285. Los logros buscan sus datos una vez cada uno.
286. El escáner de estanterías encuentra sus cajas sin recorrer la lista por cada una.
287. El QR se dibuja por tramos, no cuadro a cuadro.

## Gestos y pantalla

288. El selector deslizante mide una vez por gesto.
289. Su capa gráfica existe solo mientras se toca.
290. La ruleta ya no reserva una capa gráfica permanente.
291. Las cartas de Tinder la reservan solo al arrastrar.
292. «Quién empieza» mide el panel al poner el dedo, no en cada movimiento.
293. El gráfico de Elo mide al entrar, no en cada movimiento.
294. Las pestañas se colocan con el siguiente dibujo, sin medir dos veces.
295. Los nombres del menú se miden cuando la página ya está colocada, sin obligar a colocarla otra vez.
296. Con la sala conectada no hay ningún temporizador despertando el móvil.

## Worker (pendiente de desplegar)

297. El Worker pesa 52,6 KB en vez de 78,9.
298. Los orígenes permitidos se leen una vez.
299. Las cabeceras se añaden sin copiar la respuesta.
300. Una respuesta demasiado grande se rechaza antes de leerla.
301. La memoria para leerla se reserva justa.
302. Las fotos se convierten con la función nativa.
303. IGDB envía solo los campos que se usan.
304. YouTube también.
305. Buscar en mayúsculas o minúsculas aprovecha la misma respuesta en IGDB.
306. Lo mismo en Spotify.
307. Lo mismo en YouTube.
308. Lo mismo en BoardGameGeek.
309. Steam se recuerda un minuto.
310. Las traducciones se recuerdan una hora.
311. BoardGameGeek guarda el resultado final, ya interpretado.
312. Cada ficha de BoardGameGeek se recuerda por separado.
313. Los juegos que BoardGameGeek no tiene se recuerdan, para no volver a preguntar.

## App de Android

314. Solo lleva los textos de las bibliotecas en español e inglés.
315. Sin notas para compiladores y depuradores.
316. Sin la lista de dependencias para Google Play.
317. Sin el código del modo sin conexión de la web, que la app no usa.
