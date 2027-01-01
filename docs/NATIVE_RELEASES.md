# Publicar las aplicaciones

GitHub Releases es el único sitio del que se actualizan Android y Windows. No hay servidores de Capgo ni de nadie más.

## Una sola vez: la clave de Android

Android solo instala una actualización si lleva la misma firma que la anterior. Ejecuta estos tres comandos en PowerShell. No hace falta `pnpm`: solo Java (`keytool`) y la CLI de GitHub (`gh`). El primero y el tercero piden la contraseña: usa la misma y guárdala en tu gestor.

```powershell
keytool -genkeypair -storetype PKCS12 -keystore "$HOME\gamebox-release.jks" -alias gamebox -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=GameBox"
```

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\gamebox-release.jks")) | gh secret set ANDROID_KEYSTORE_BASE64 --repo Danix29/GameBox
```

```powershell
gh secret set ANDROID_KEYSTORE_PASSWORD --repo Danix29/GameBox
```

- Guarda una copia de `gamebox-release.jks` fuera del ordenador. **Si se pierde, nadie podrá actualizar:** habría que desinstalar GameBox e instalarlo de nuevo.
- La clave se queda en tu carpeta de usuario, fuera del repositorio. `.gitignore` bloquea `*.jks` y `*.keystore`.

## Una sola vez: la clave que firma las actualizaciones

Cada versión lleva una firma poscuántica (**ML-DSA-65, FIPS 204**). La clave privada vive solo en tu ordenador, cifrada con una contraseña (scrypt y AES-256-GCM). GitHub no la tiene, así que quien entre en tu cuenta de GitHub no puede publicar nada que las aplicaciones acepten.

Desde la carpeta del repositorio, crea dos claves: la de uso diario y una de reserva. Solo hace falta Node, con las dependencias instaladas. Cada comando pide una contraseña nueva de 12 caracteres o más.

```powershell
node scripts/ota-keygen.mjs "$HOME\gamebox-ota.key"
```

```powershell
node scripts/ota-keygen.mjs "$HOME\gamebox-ota-reserva.key"
```

- El script añade la parte **pública** a `packages/core/src/ota-public-keys.json`. Ese archivo sí va en Git, y las aplicaciones lo llevan dentro desde la siguiente versión.
- Guarda los dos `.key` fuera del ordenador, la reserva en otro sitio distinto. El script se niega a guardarlos en el repositorio y `.gitignore` bloquea `*.key`.
- Sin ninguna clave pública en ese archivo, `release.yml` se para y las aplicaciones rechazan cualquier actualización.

## Secretos opcionales

Con el mismo `gh secret set`: `PROXY_URL` (dirección del Worker) y `VAPID_PUBLIC_KEY`. Sin ellos, la app funciona sin importaciones de BGG, Steam e IGDB ni notificaciones. `SUPABASE_URL` y `SUPABASE_ANON_KEY` ya están.

## Publicar una versión

1. Cambia `version` en el `package.json` de la raíz. Es la única versión: la leen la web, Gradle y Tauri.
2. Si la interfaz usa algo nuevo de Kotlin, sube también `minNativeVersion` en `apps/android/package.json`. Las apps anteriores pedirán el APK en vez de descargar solo la interfaz.
3. Mergea a `main` y crea la etiqueta:

```powershell
git tag v1.2.0; git push origin v1.2.0
```

4. `release.yml` compila, calcula los SHA-256 y deja un **borrador**, que nadie más ve. Cuando termine, fírmalo y publícalo:

```powershell
node scripts/ota-release.mjs 1.2.0 "$HOME\gamebox-ota.key"
```

Ese comando descarga el borrador, comprueba que cada archivo coincide con el manifiesto, te enseña las huellas, firma, sube la firma y publica. La primera vez pide la contraseña de la clave; las siguientes, solo Intro para confirmar. Necesita `gh` con tu sesión iniciada. Durante unos minutos, GitHub puede seguir dando la versión anterior a quien la pidió hace poco; se arregla solo. Para firmar en un ordenador sin red, descarga la carpeta del borrador y usa `node scripts/ota-sign.mjs <versión> <carpeta> <clave>`.

La contraseña se guarda en `gamebox-ota.key.password`, junto a la clave, cifrada por Windows (**DPAPI**) para tu cuenta en este ordenador. En otro ordenador u otra cuenta no sirve, y se vuelve a pedir. Conviene saber:

- **Cualquier programa que se ejecute con tu cuenta puede descifrarla.** Antes, un programa malicioso necesitaba además que escribieras la contraseña. GitHub sigue sin tener la clave.
- Sigue haciendo falta tenerla apuntada: la copia de la clave que guardas fuera no se abre sin ella.
- Para que vuelva a pedirla siempre, borra ese archivo antes de firmar. Fuera de Windows no se guarda nunca.

La firma dice «esto lo he publicado yo», no «esto está bien compilado»: los archivos los sigue compilando GitHub. Antes de firmar, mira que el borrador salga de la etiqueta que acabas de crear.

Archivos de cada versión:

| Archivo | Para qué |
|---|---|
| `web-bundle.zip` | Interfaz. Android la descarga sola (capa 1) |
| `GameBox-X.Y.Z.apk` | Aplicación de Android firmada (capa 2) |
| `GameBox-X.Y.Z-setup.exe` | Instalador de Windows |
| `ota-manifest.json` | Lo que leen las aplicaciones para saber si hay algo nuevo |
| `ota-manifest.sig` | Firma ML-DSA-65 del manifiesto |
| `SHA256SUMS.txt` | Huellas de todo menos la firma |

- La etiqueta tiene que coincidir con `version`; si no, el workflow se para.
- Sin la clave de Android, una etiqueta prepara todo menos el APK y deja un aviso.
- Si ya hay una versión o un borrador con ese número, se para. Un borrador que no quieras se borra en GitHub.
- A mano (**Actions > Release > Run workflow**) compila sin dejar borrador, para probar. Si pides APK firmado y falta la clave, falla y lo dice.

## Qué comprueba cada dispositivo

- `ota-manifest.sig` firma ese manifiesto con una de las claves que la aplicación lleva dentro. Se comprueba primero en Kotlin o Rust y otra vez en la página. Sin firma válida no se lee nada más.
- En Android, Kotlin solo descarga las direcciones y huellas escritas en el último manifiesto firmado, pida lo que pida la página.
- La dirección empieza por `https://github.com/Danix29/GameBox/releases/download/vX.Y.Z/` y es de esa misma versión.
- El SHA-256 coincide. Si no, el archivo se borra y no se instala nada.
- El APK es `io.github.danix29.gamebox`, más nuevo que el instalado y con la misma firma.
- Si la interfaz nueva no abre en 10 segundos, Android vuelve sola a la anterior.

El instalador de Windows no lleva firma de Microsoft: SmartScreen avisará la primera vez. Una firma de confianza es de pago.

## Formato de la firma

`ota-manifest.json` no cambia: las versiones 1.1.1 y anteriores rechazan campos que no conocen y se quedarían sin actualizar. La firma va en un archivo aparte, `ota-manifest.sig`, de texto ASCII con saltos `\n`, también al final:

```text
gamebox-ota-signature-v1
1.2.0
<identificador de la clave> <firma>
```

- **Identificador:** los 8 primeros bytes del SHA-256 de la clave pública, en 16 caracteres hexadecimales en minúscula.
- **Firma:** 3309 bytes en base64, siempre 4412 caracteres sin relleno.
- De una a cuatro líneas de firma. Basta con que una sea buena y de una clave conocida.

Lo que se firma son estas cuatro líneas, unidas con `\n` y sin salto final:

```text
v1
1.2.0
<SHA-256 de los bytes exactos de ota-manifest.json, en minúscula>
https://github.com/Danix29/GameBox/releases/download/v1.2.0/ota-manifest.json
```

- **ML-DSA-65 puro** (no HashML-DSA), con el contexto `gamebox-ota-v1`. FIPS 204 mezcla el contexto en la firma, así que una hecha para otra cosa no vale aquí.
- Se firma la huella de los bytes, no el JSON reescrito: no hay que ponerse de acuerdo en cómo ordenar claves o espacios. El manifiesto lleva a su vez el SHA-256 de cada archivo.

| Resultado | Cuándo |
|---|---|
| `valid` | Una firma buena de una clave conocida |
| `malformed` | El archivo no tiene exactamente esa forma |
| `unknown_schema` | La cabecera es de otra versión del formato |
| `unknown_key` | Ninguna firma es de una clave conocida |
| `bad_signature` | La clave es conocida, pero la firma no vale para ese manifiesto |

## Cómo se garantiza que los tres lenguajes hacen lo mismo

| Lenguaje | Código | Biblioteca |
|---|---|---|
| TypeScript | `packages/core/src/ota-signature.ts` | `@noble/post-quantum` |
| Rust | `apps/desktop-agent/src-tauri/src/ota_signature.rs` | `ml-dsa` (RustCrypto) |
| Kotlin | `updater/OtaSignature.kt` | `bcprov-jdk18on` (BouncyCastle) |

- Las tres leen las claves del mismo `ota-public-keys.json` al compilar.
- `fixtures/pqc-ota-vectors.json` tiene los casos: firmas válidas, manifiesto cambiado en un byte, firma cortada o corrupta, clave y contexto erróneos, esquema desconocido, rotación y formatos extraños. `vitest`, `cargo test` y `gradlew testDebugUnitTest` exigen el mismo resultado en todos.
- Además, con la misma semilla las tres tienen que dar **la misma clave pública y la misma firma, byte a byte**.
- El archivo lo genera `packages/core/test/ota-vectors.ts` sin nada aleatorio, y una prueba comprueba que coincide. Tras un cambio querido: `pnpm --filter @gamebox/core exec vitest run ota-signature -u`.
- Las claves de los vectores son públicas. Una prueba en cada lenguaje impide que entren entre las de verdad.

## Cambiar de clave

Cada aplicación instalada solo conoce las claves que había cuando se compiló, y hay quien se salta versiones. Por eso se cambia en tres pasos:

1. Crea la clave nueva con `ota-keygen.mjs`. Las aplicaciones de la siguiente versión llevarán las dos.
2. Firma con las dos: `node scripts/ota-release.mjs 1.3.0 "$HOME\gamebox-ota.key" "$HOME\gamebox-ota-nueva.key"`. Las antiguas aceptan la primera firma, y las nuevas, cualquiera.
3. Cuando nadie use ya una versión que solo conozca la antigua, quítala de `ota-public-keys.json`.

| Si pasa esto | Haz esto |
|---|---|
| Pierdes la clave diaria | Firma con la de reserva, que las aplicaciones ya conocen, y crea otra |
| Te la roban | Quítala de `ota-public-keys.json`, crea otra y publica cuanto antes, firmando con la de reserva. Quien no actualice sigue confiando en la robada, aunque el ladrón necesitaría además entrar en GitHub |
| Pierdes las dos | Las aplicaciones instaladas dejan de actualizarse solas. Hay que descargar a mano el APK o el instalador, que se instalan encima sin perder datos |
