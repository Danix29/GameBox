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

Secretos opcionales, con el mismo `gh secret set`: `PROXY_URL` (dirección del Worker) y `VAPID_PUBLIC_KEY`. Sin ellos, la app funciona sin importaciones de BGG, Steam e IGDB ni notificaciones. `SUPABASE_URL` y `SUPABASE_ANON_KEY` ya están.

## Publicar una versión

1. Cambia `version` en el `package.json` de la raíz. Es la única versión: la leen la web, Gradle y Tauri.
2. Si la interfaz usa algo nuevo de Kotlin, sube también `minNativeVersion` en `apps/android/package.json`. Las apps anteriores pedirán el APK en vez de descargar solo la interfaz.
3. Mergea a `main` y crea la etiqueta:

```powershell
git tag v1.0.0; git push origin v1.0.0
```

`release.yml` compila, calcula los SHA-256 y publica:

| Archivo | Para qué |
|---|---|
| `web-bundle.zip` | Interfaz. Android la descarga sola (capa 1) |
| `GameBox-X.Y.Z.apk` | Aplicación de Android firmada (capa 2) |
| `GameBox-X.Y.Z-setup.exe` | Instalador de Windows |
| `ota-manifest.json` | Lo que leen las aplicaciones para saber si hay algo nuevo |
| `SHA256SUMS.txt` | Huellas de todo lo anterior |

- La etiqueta tiene que coincidir con `version`; si no, el workflow se para.
- Sin clave, una etiqueta publica todo menos el APK y deja un aviso.
- A mano (**Actions > Release > Run workflow**) compila sin publicar, para probar. Si pides APK firmado y falta la clave, falla y lo dice.

## Qué comprueba cada dispositivo

- La dirección empieza por `https://github.com/Danix29/GameBox/releases/download/vX.Y.Z/` y es de esa misma versión.
- El SHA-256 coincide. Si no, el archivo se borra y no se instala nada.
- El APK es `io.github.danix29.gamebox`, más nuevo que el instalado y con la misma firma.
- Si la interfaz nueva no abre en 10 segundos, Android vuelve sola a la anterior.

El instalador de Windows no está firmado: SmartScreen avisará la primera vez. Una firma de confianza es de pago.
