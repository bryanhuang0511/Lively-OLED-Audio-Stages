'use strict';

const { spawn, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const SPECIAL_STAGES = ['babymonster_full_choom'];
const FORBIDDEN_PATTERNS = [
  /AudioContext/i,
  /webkitAudioContext/i,
  /getUserMedia/i,
  /audio-input/i,
  /shadowBlur/i,
  /Math\.random\s*\(/
];

function findEdgeExecutable() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    process.env.EDGE_PATH || ''
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function auditSpecialStage(name) {
  const stageDir = path.join(ROOT, 'special', name);
  const indexPath = path.join(stageDir, 'index.html');
  const manifestPath = path.join(stageDir, 'LivelyInfo.json');
  const previewPath = path.join(stageDir, 'assets', 'preview.png');

  assert(fs.existsSync(indexPath), `Missing index.html in special/${name}`);
  assert(fs.existsSync(manifestPath), `Missing LivelyInfo.json in special/${name}`);
  assert(fs.existsSync(previewPath), `Missing assets/preview.png in special/${name}`);

  const htmlSrc = fs.readFileSync(indexPath, 'utf8');
  for (const pat of FORBIDDEN_PATTERNS) {
    assert(!pat.test(htmlSrc), `[${name}] Forbidden pattern ${pat} found in special/${name}/index.html`);
  }

  const drawMatch = htmlSrc.match(/function\s+drawFrostedStageLogo[\s\S]*?(?=\n\s*\/\/\s*=+|\n\s*function\s+frame)/);
  const frameMatch = htmlSrc.match(/function\s+frame\s*\([\s\S]*?<\/script>/);
  const hotCode = (drawMatch ? drawMatch[0] : '') + '\n' + (frameMatch ? frameMatch[0] : '');
  assert(hotCode.trim().length > 0, `[${name}] Could not locate drawFrostedStageLogo/frame for hot-loop audit`);
  assert(!/filter\s*=\s*['"`]blur\(/i.test(hotCode), `[${name}] Hot-loop filter='blur(...)' detected`);

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.strictEqual(manifest.Type, 1, `[${name}] LivelyInfo.json Type must be 1`);
  assert.strictEqual(manifest.FileName, 'index.html', `[${name}] LivelyInfo.json FileName must be index.html`);
  assert.strictEqual(manifest.Arguments, '--audio', `[${name}] LivelyInfo.json Arguments must be --audio`);
  assert(
    typeof manifest.AppVersion === 'string' && manifest.AppVersion.startsWith('1.0.0'),
    `[${name}] LivelyInfo.json AppVersion must start with 1.0.0, got ${manifest.AppVersion}`
  );
  assert.strictEqual(manifest.Thumbnail, 'assets/preview.png', `[${name}] LivelyInfo.json Thumbnail must be assets/preview.png`);
  assert.strictEqual(manifest.Preview, 'assets/preview.png', `[${name}] LivelyInfo.json Preview must be assets/preview.png`);
  console.log(`[static-audit] special/${name} HTML & LivelyInfo.json OK`);
  return indexPath;
}

async function testSpecialStage(name, port) {
  const edgePath = findEdgeExecutable();
  assert(edgePath, 'Microsoft Edge executable not found');
  const fsPath = auditSpecialStage(name);
  const htmlPath = fsPath.replace(/\\/g, '/');
  const tempDir = path.join(process.env.TEMP, `edge_special_smoke_${name}_${Date.now()}`);

  const proc = spawn(edgePath, [
    '--headless=new',
    '--window-size=1280,720',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${tempDir}`,
    `file:///${htmlPath}`
  ], { stdio: 'ignore' });

  const cleanup = () => {
    try { execSync(`taskkill /F /T /PID ${proc.pid}`, { stdio: 'ignore' }); } catch (_) {}
    try { proc.kill(); } catch (_) {}
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (_) {}
  };

  let wsUrl = null;
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 200));
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      const pageTarget = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
      if (pageTarget) {
        wsUrl = pageTarget.webSocketDebuggerUrl;
        break;
      }
    } catch (_) {}
  }

  if (!wsUrl) {
    cleanup();
    throw new Error(`[${name}] Failed to connect to Edge CDP within 6s`);
  }

  const ws = new WebSocket(wsUrl);
  let msgId = 1;
  const errors = [];

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = msgId++;
    const handler = (evt) => {
      const data = JSON.parse(evt.data);
      if (data.id === id) {
        ws.removeEventListener('message', handler);
        if (data.error) reject(data.error);
        else resolve(data.result);
      }
    };
    ws.addEventListener('message', handler);
    ws.send(JSON.stringify({ id, method, params }));
  });

  try {
    await new Promise(resolve => ws.addEventListener('open', resolve));
    await send('Runtime.enable');
    await send('Log.enable');

    ws.addEventListener('message', (evt) => {
      const data = JSON.parse(evt.data);
      if (data.method === 'Log.entryAdded' && data.params.entry && data.params.entry.level === 'error') {
        errors.push(`Log error: ${data.params.entry.text}`);
      }
      if (data.method === 'Runtime.consoleAPICalled' && data.params.type === 'error') {
        errors.push(`Console error: ${JSON.stringify(data.params.args)}`);
      }
      if (data.method === 'Runtime.exceptionThrown') {
        errors.push(`Exception: ${JSON.stringify(data.params.exceptionDetails)}`);
      }
    });

    await send('Emulation.setDeviceMetricsOverride', {
      width: 1280, height: 720, deviceScaleFactor: 1, mobile: false
    });

    let domCheck = null;
    for (let i = 0; i < 30; i++) {
      const res = await send('Runtime.evaluate', {
        expression: `(() => ({
          hasListener: typeof window.livelyAudioListener === 'function',
          hasPlaybackGate: typeof window.livelyWallpaperPlaybackChanged === 'function',
          hasMetrics: typeof window.__stageMetrics === 'function',
          uiCount: document.querySelectorAll('button, input, #hud, #drop-overlay').length,
          canvasCount: document.querySelectorAll('canvas').length,
          hasStage: !!document.getElementById('stage'),
          metrics: typeof window.__stageMetrics === 'function' ? window.__stageMetrics() : null
        }))()`,
        returnByValue: true
      });
      const v = res && res.result ? res.result.value : null;
      if (v && v.hasListener && v.hasStage && v.metrics) {
        domCheck = v;
        break;
      }
      await new Promise(r => setTimeout(r, 100));
    }

    assert(domCheck, `[${name}] Page did not initialize within 3s`);
    assert.strictEqual(domCheck.hasPlaybackGate, true, `[${name}] Missing livelyWallpaperPlaybackChanged`);
    assert.strictEqual(domCheck.uiCount, 0, `[${name}] Expected 0 HTML UI elements, found ${domCheck.uiCount}`);
    assert.strictEqual(domCheck.canvasCount, 1, `[${name}] Expected 1 canvas, found ${domCheck.canvasCount}`);
    assert(domCheck.metrics.songClock < 0, `[${name}] Expected initial songClock < 0, got ${domCheck.metrics.songClock}`);

    // Pause/resume gate
    const pauseRes = await send('Runtime.evaluate', {
      expression: `(() => {
        window.livelyWallpaperPlaybackChanged(JSON.stringify({ IsPaused: true }));
        const paused = window.__stageMetrics().isPaused;
        window.livelyWallpaperPlaybackChanged(JSON.stringify({ IsPaused: false }));
        const resumed = window.__stageMetrics().isPaused;
        return { paused, resumed };
      })()`,
      returnByValue: true
    });
    const pv = pauseRes.result.value;
    assert.strictEqual(pv.paused, true, `[${name}] Pause state mismatch`);
    assert.strictEqual(pv.resumed, false, `[${name}] Resume state mismatch`);

    // Trigger songClock start via active audio frames
    for (let step = 0; step < 10; step++) {
      await send('Runtime.evaluate', {
        expression: `(() => {
          const arr = new Array(128).fill(0.18);
          for (let i = 0; i < 6; i++) arr[i] = 0.55;
          for (let i = 18; i < 42; i++) arr[i] = 0.42;
          window.livelyAudioListener(arr);
        })()`
      });
      await new Promise(r => setTimeout(r, 80));
    }

    const activeRes = await send('Runtime.evaluate', {
      expression: `(() => {
        const c = document.getElementById('stage');
        const ctx = c.getContext('2d');
        const y0 = Math.floor(c.height * 0.42);
        const h = Math.max(10, Math.floor(c.height * 0.16));
        const pix = ctx.getImageData(0, y0, c.width, h).data;
        let centerMaxRGB = 0;
        for (let i = 0; i < pix.length; i += 16) {
          const m = Math.max(pix[i], pix[i + 1], pix[i + 2]);
          if (m > centerMaxRGB) centerMaxRGB = m;
        }
        const midBot = ctx.getImageData(Math.floor(c.width * 0.5), c.height - 1, 1, 1).data;
        const edgeMaxRGB = Math.max(midBot[0], midBot[1], midBot[2]);
        const m = window.__stageMetrics();
        return {
          energyState: m.energyState,
          songClock: m.songClock,
          centerMaxRGB,
          edgeMaxRGB
        };
      })()`,
      returnByValue: true
    });
    const av = activeRes.result.value;
    assert.notStrictEqual(av.energyState, 'IDLE', `[${name}] Expected ACTIVE energyState after audio input`);
    assert(av.songClock >= 0, `[${name}] Expected songClock >= 0 after first sound, got ${av.songClock}`);
    assert(av.centerMaxRGB > 40, `[${name}] Expected lit center pixels (> 40), got ${av.centerMaxRGB}`);
    assert(av.edgeMaxRGB > 10, `[${name}] Expected lit edge glow (> 10), got ${av.edgeMaxRGB}`);

    // Silence >= 0.8s reset to IDLE and songClock = -1
    for (let step = 0; step < 12; step++) {
      await send('Runtime.evaluate', {
        expression: `window.livelyAudioListener(new Array(128).fill(0));`
      });
      await new Promise(r => setTimeout(r, 100));
    }
    const idleRes = await send('Runtime.evaluate', {
      expression: `(() => {
        const m = window.__stageMetrics();
        return { energyState: m.energyState, songClock: m.songClock };
      })()`,
      returnByValue: true
    });
    const iv = idleRes.result.value;
    assert.strictEqual(iv.energyState, 'IDLE', `[${name}] Expected IDLE after >= 0.8s silence, got ${iv.energyState}`);
    assert(iv.songClock < 0, `[${name}] Expected songClock < 0 reset after silence, got ${iv.songClock}`);
    assert.strictEqual(errors.length, 0, `[${name}] Runtime/Console errors: ${errors.join('; ')}`);

    console.log(`PASS special/${name} (songClock=${av.songClock.toFixed(2)}s -> reset=${iv.songClock}, centerMaxRGB=${av.centerMaxRGB}, edgeMaxRGB=${av.edgeMaxRGB}, uiCount=0)`);
  } finally {
    try { ws.close(); } catch (_) {}
    cleanup();
  }
}

async function main() {
  for (let i = 0; i < SPECIAL_STAGES.length; i++) {
    await testSpecialStage(SPECIAL_STAGES[i], 9350 + i);
  }
  console.log('ALL SPECIAL STAGE SMOKE TESTS PASSED');
  process.exit(0);
}

main().catch(err => {
  console.error('Special stage smoke test failed:', err);
  process.exit(1);
});
