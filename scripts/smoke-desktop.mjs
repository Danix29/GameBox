// Opens the Windows app that is about to be published and checks that it works.
// Usage: node scripts/smoke-desktop.mjs <gamebox-desktop.exe>
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

/** As administrator it has to come from the registry instead: see release.yml. */
const PORT = 9333;
const exe = process.argv[2];
if (!exe) throw new Error('Usage: node scripts/smoke-desktop.mjs <exe>');

const app = spawn(exe, {
  stdio: 'inherit',
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
});

async function retry(what, attempt) {
  for (let left = 60; left > 0; left--) {
    const value = await attempt().catch(() => null);
    if (value) return value;
    await sleep(500);
  }
  throw new Error(`Timed out: ${what}`);
}

try {
  const page = await retry('the window did not open', async () => {
    const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    return targets.find(({ type, url }) => type === 'page' && url.includes('tauri.localhost'));
  });
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('The page does not answer'));
  });
  let lastId = 0;
  const run = (expression) =>
    new Promise((resolve, reject) => {
      const id = ++lastId;
      const onMessage = ({ data }) => {
        const message = JSON.parse(data);
        if (message.id !== id) return;
        socket.removeEventListener('message', onMessage);
        if (message.error) return reject(new Error(message.error.message));
        const { exceptionDetails, result } = message.result;
        if (exceptionDetails) reject(new Error(JSON.stringify(exceptionDetails)));
        else resolve(result.value);
      };
      socket.addEventListener('message', onMessage);
      const params = { expression, awaitPromise: true, returnByValue: true };
      socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params }));
    });
  const invoke = (command, args = {}) =>
    run(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)})
      .then((value) => ({ value }), (error) => ({ error: String(error) }))`);
  const text = () => run('document.querySelector("main")?.innerText ?? ""');

  // The window is listed before its page loads, and a change of hash made then is lost.
  await retry('the interface did not start', () => run('document.querySelector("main") !== null'));
  await run('location.hash = "#/dispositivos"');
  await retry('the page of devices did not open', async () => (await text()).includes('de escritorio')).catch(async (error) => {
    console.error(await run('`${location.href} ${document.readyState}: ${document.body.innerText.slice(0, 600)}`'));
    throw error;
  });
  console.log('OK the interface opens');

  const config = {
    steam: true, epic: true, hydra: true, hydraFolder: null, playnite: true, playniteExport: null,
    romFolders: [{ path: 'C:\\Windows', platformId: 'emulator_retro' }],
  };
  const { value: report, error } = await invoke('scan_pc_sources', { config });
  assert.equal(error, undefined);
  assert.equal(report.sources.length, 5);
  assert.deepEqual([report.sources[4].state, report.sources[4].games], ['not_found', []]);
  console.log('OK the scanners answer and refuse a folder that nobody chose');

  for (const command of ['plugin:fs|read_text_file', 'plugin:shell|execute', 'plugin:opener|open_path']) {
    assert.ok((await invoke(command, { path: 'C:\\Windows\\win.ini' })).error, command);
  }
  console.log('OK no command reads files or runs programs');

  await run('void (location.href = "https://example.com/")');
  await sleep(1500);
  assert.match(await run('location.href'), /tauri\.localhost/);
  assert.equal(await run('navigator.serviceWorker?.getRegistrations().then((all) => all.length) ?? 0'), 0);
  console.log('OK the window stays in GameBox, without a service worker');
  socket.close();
} finally {
  app.kill();
}
