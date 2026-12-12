'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const os = require('os');
const zlib = require('zlib');
const assert = require('assert');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const STAGE_DIR = path.join(ROOT, 'stages', 'rainbow_lattice');
const INDEX_PATH = path.join(STAGE_DIR, 'index.html');
const MANIFEST_PATH = path.join(STAGE_DIR, 'LivelyInfo.json');
const PREVIEW_PATH = path.join(STAGE_DIR, 'assets', 'preview.png');

const FORBIDDEN_PATTERNS = [
  { name: 'AudioContext', re: /AudioContext/i },
  { name: 'webkitAudioContext', re: /webkitAudioContext/i },
  { name: 'getUserMedia', re: /getUserMedia/i },
  { name: 'audio-input', re: /audio-input/i },
  { name: 'shadowBlur', re: /shadowBlur/i },
  { name: 'Math.random', re: /Math\.random\s*\(/ },
  { name: 'hot-loop blur filter', re: /filter\s*=\s*['"]blur\(/i },
  { name: 'bufferSubData', re: /bufferSubData/ }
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

function runStaticAudit() {
  const html = fs.readFileSync(INDEX_PATH, 'utf8');
  for (const rule of FORBIDDEN_PATTERNS) {
    assert(!rule.re.test(html), `Forbidden pattern "${rule.name}" found in rainbow_lattice/index.html`);
  }
  assert(/transformFeedbackVaryings/.test(html), 'Missing WebGL2 transformFeedbackVaryings in rainbow_lattice/index.html');
  assert(/beginTransformFeedback/.test(html), 'Missing WebGL2 beginTransformFeedback in rainbow_lattice/index.html');

  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  assert.strictEqual(manifest.Type, 1, 'LivelyInfo.json Type must be 1');
  assert.strictEqual(manifest.FileName, 'index.html', 'LivelyInfo.json FileName must be index.html');
  assert.strictEqual(manifest.Arguments, '--audio', 'LivelyInfo.json Arguments must be --audio');
  assert.strictEqual(manifest.Thumbnail, 'assets/preview.png', 'LivelyInfo.json Thumbnail must be assets/preview.png');
  assert.strictEqual(manifest.Preview, 'assets/preview.png', 'LivelyInfo.json Preview must be assets/preview.png');
  console.log('[static-audit] rainbow_lattice HTML (Transform Feedback, 0 bufferSubData) & LivelyInfo.json OK');
}

function startStaticServer(dir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0];
      const relPath = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
      const fullPath = path.join(dir, relPath);
      if (!fullPath.startsWith(dir) || !fs.existsSync(fullPath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      const mime = ext === '.html' ? 'text/html; charset=utf-8'
        : ext === '.json' ? 'application/json; charset=utf-8'
        : ext === '.png' ? 'image/png'
        : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function launchEdge(url, width, height) {
  const edgeExe = findEdgeExecutable();
  assert(edgeExe, 'Microsoft Edge executable not found');
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'rainbow_lattice_edge_'));

  const args = [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu-sandbox',
    '--enable-webgl',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    `--window-size=${width},${height}`,
    '--remote-debugging-port=0',
    `--user-data-dir=${tmpProfile}`,
    url
  ];

  const proc = spawn(edgeExe, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderrBuf = '';
  const wsUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for Edge DevTools WS URL: ' + stderrBuf)), 15000);
    proc.stderr.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      stderrBuf += text;
      const m = text.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Edge exited prematurely with code ${code}: ${stderrBuf}`));
    });
  });

  const parsed = new URL(wsUrl);
  const targetsRes = await fetch(`http://${parsed.host}/json/list`);
  const targets = await targetsRes.json();
  const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
  assert(pageTarget && pageTarget.webSocketDebuggerUrl, 'No CDP page target found');

  return { proc, pageWsUrl: pageTarget.webSocketDebuggerUrl, tmpProfile };
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else {
        this.events.push(msg);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJS(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (res.exceptionDetails) {
      throw new Error('JS exception: ' + JSON.stringify(res.exceptionDetails));
    }
    return res.result ? res.result.value : undefined;
  }

  close() {
    try { this.ws.close(); } catch (e) {}
  }
}

function parsePngPixels(pngBuffer) {
  let offset = 8;
  let width = 0, height = 0, bitDepth = 0, colorType = 0;
  const idatChunks = [];
  while (offset < pngBuffer.length) {
    const len = pngBuffer.readUInt32BE(offset);
    const type = pngBuffer.toString('ascii', offset + 4, offset + 8);
    const data = pngBuffer.subarray(offset + 8, offset + 8 + len);
    offset += 12 + len;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }
  assert.strictEqual(bitDepth, 8, 'Expected 8-bit PNG screenshot');
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  const pixels = new Uint8Array(width * height * bpp);

  function paeth(a, b, c) {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
  }

  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    const outRow = y * stride;
    for (let x = 0; x < stride; x++) {
      const v = raw[rowStart + 1 + x];
      const a = x >= bpp ? pixels[outRow + x - bpp] : 0;
      const b = y > 0 ? pixels[outRow - stride + x] : 0;
      const c = (x >= bpp && y > 0) ? pixels[outRow - stride + x - bpp] : 0;
      let val = v;
      if (filter === 1) val = (v + a) & 0xff;
      else if (filter === 2) val = (v + b) & 0xff;
      else if (filter === 3) val = (v + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (v + paeth(a, b, c)) & 0xff;
      pixels[outRow + x] = val;
    }
  }
  return { width, height, bpp, pixels };
}

function analyzeScreenshotPixels(pngBuffer) {
  const { width, height, bpp, pixels } = parsePngPixels(pngBuffer);
  let total = 0;
  let blackBg = 0;
  let litTotal = 0;
  let leftWingLit = 0;
  let rightWingLit = 0;
  let centerLit = 0;
  let innerCoreLit = 0;
  let outerEdgeLit = 0;
  let hueSectorMask = 0;
  const cxMid = width * 0.5;
  const cyMid = height * 0.5;
  const coreRadius = Math.min(width, height) * 0.35;

  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      total++;
      const idx = (y * width + x) * bpp;
      const r = pixels[idx];
      const g = pixels[idx + 1];
      const b = pixels[idx + 2];
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      if (mx <= 4) {
        blackBg++;
      } else if (mx >= 45) {
        litTotal++;
        if (x < width * 0.25) leftWingLit++;
        if (x > width * 0.75) rightWingLit++;
        if (x >= width * 0.35 && x <= width * 0.65) centerLit++;
        if (Math.hypot(x - cxMid, y - cyMid) < coreRadius) innerCoreLit++;
        if (x < width * 0.06 || x > width * 0.94 || y < height * 0.06 || y > height * 0.94) outerEdgeLit++;
        if (mx - mn >= 35) {
          if (r > g && r > b) hueSectorMask |= 1;
          if (g > r && g >= b) hueSectorMask |= 2;
          if (b > r && b >= g) hueSectorMask |= 4;
          if (r > 120 && g > 120 && b < 80) hueSectorMask |= 8;
        }
      }
    }
  }

  return {
    width,
    height,
    blackRatio: blackBg / Math.max(1, total),
    litTotal,
    leftWingLit,
    rightWingLit,
    centerLit,
    innerCoreLit,
    outerEdgeLit,
    hueSectorMask
  };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runHeadlessTests() {
  const { server, port } = await startStaticServer(STAGE_DIR);
  const url = `http://127.0.0.1:${port}/index.html`;
  let edge = null;
  let cdp = null;

  try {
    edge = await launchEdge('about:blank', 1280, 720);
    cdp = new CDPClient(edge.pageWsUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const origRAF = window.requestAnimationFrame.bind(window);
        window.__origRAF = origRAF;
        window.__lastStageRAF = null;
        window.__holdStageRAF = false;
        window.requestAnimationFrame = function (cb) {
          window.__lastStageRAF = cb;
          if (window.__holdStageRAF) return 999999;
          return origRAF(cb);
        };
      })();`
    });
    await cdp.send('Page.navigate', { url });

    const consoleErrors = [];
    cdp.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') {
        consoleErrors.push(JSON.stringify(m.params));
      }
    });

    await cdp.evalJS('document.readyState === "complete"');
    await sleep(250);

    // 1. UI & canvas & metrics checks
    const initCheck = await cdp.evalJS(`(() => {
      return {
        uiCount: document.querySelectorAll('button, input, #hud, #drop-overlay').length,
        canvasCount: document.querySelectorAll('canvas').length,
        hasAudioHook: typeof window.livelyAudioListener === 'function',
        hasPlaybackHook: typeof window.livelyWallpaperPlaybackChanged === 'function',
        metrics: window.__stageMetrics()
      };
    })()`);

    assert.strictEqual(initCheck.uiCount, 0, 'Stage must have zero HTML UI elements');
    assert.strictEqual(initCheck.canvasCount, 1, 'Stage must have exactly 1 canvas');
    assert.strictEqual(initCheck.hasAudioHook, true, 'Missing livelyAudioListener');
    assert.strictEqual(initCheck.hasPlaybackHook, true, 'Missing livelyWallpaperPlaybackChanged');
    assert.strictEqual(initCheck.metrics.particleCount, 2800, 'Particle count must be 2800');
    assert.strictEqual(initCheck.metrics.renderer, 'webgl2-tf', 'Renderer must be webgl2-tf under SwiftShader');
    assert(initCheck.metrics.aspectX > 1.65 && Math.abs(initCheck.metrics.aspectY - 1.0) < 0.01,
      `Expected widescreen aspect (>1.65, 1.0), got (${initCheck.metrics.aspectX}, ${initCheck.metrics.aspectY})`);
    console.log('[headless-init]', JSON.stringify(initCheck.metrics));

    // 2. Low-volume wakeup check (0.02 amplitude)
    const wakeMetrics = await cdp.evalJS(`(() => {
      const arr = new Float32Array(128);
      for (let i = 2; i < 24; i++) arr[i] = 0.02;
      window.livelyAudioListener(arr);
      return window.__stageMetrics();
    })()`);
    assert.strictEqual(wakeMetrics.energyState, 'ACTIVE', 'Low-volume signal (0.02) must wake stage to ACTIVE');
    console.log('[low-volume-wakeup] energyState =', wakeMetrics.energyState);

    // 3. Measure 20-frame active audio + render tick CPU cost
    const pureCost = await cdp.evalJS(`(async () => {
      let audioCostSum = 0;
      let tickCostSum = 0;
      const arr = new Float32Array(128);
      for (let i = 0; i < 128; i++) arr[i] = i < 8 ? 0.72 : (i < 40 ? 0.32 : 0.18);
      window.__holdStageRAF = true;
      const realNow = performance.now.bind(performance);
      let virtualNow = realNow();
      for (let f = 0; f < 20; f++) {
        virtualNow += 16.67;
        const tA = realNow();
        arr[10 + (f % 15)] = 0.58;
        window.livelyAudioListener(arr);
        audioCostSum += realNow() - tA;

        if (typeof window.__lastStageRAF === 'function') {
          const cb = window.__lastStageRAF;
          window.__lastStageRAF = null;
          const tR = realNow();
          cb(virtualNow);
          tickCostSum += realNow() - tR;
        }
      }
      window.__holdStageRAF = false;
      if (typeof window.__lastStageRAF === 'function') {
        window.__origRAF(window.__lastStageRAF);
      }
      return { avgAudioStepMs: audioCostSum / 20, avgTickCpuMs: tickCostSum / 20 };
    })()`);
    console.log('[cpu-cost-20f]', JSON.stringify(pureCost));
    assert(pureCost.avgAudioStepMs <= 6.94, `Audio step budget exceeded 6.94ms: ${pureCost.avgAudioStepMs}`);

    // 4. Steady verse -> chorus section switching
    const switchResult = await cdp.evalJS(`(() => {
      let virtualNow = performance.now();
      const realNow = performance.now.bind(performance);
      performance.now = () => virtualNow;

      const verseArr = new Float32Array(128);
      for (let i = 0; i < 128; i++) {
        verseArr[i] = i < 8 ? 0.22 : (i < 36 ? 0.26 : 0.08);
      }

      let firstK = window.__stageMetrics().activeK;
      let verseChanges = 0;
      let prevK = firstK;
      for (let step = 0; step < 250; step++) {
        virtualNow += 60;
        verseArr[16] = 0.28;
        window.livelyAudioListener(verseArr);
        const curK = window.__stageMetrics().activeK;
        if (curK !== prevK) {
          verseChanges++;
          prevK = curK;
        }
      }
      const afterVerse = window.__stageMetrics();

      const chorusArr = new Float32Array(128);
      for (let i = 0; i < 128; i++) {
        chorusArr[i] = i <= 6 ? 0.92 : (i <= 36 ? 0.42 : 0.65);
      }
      for (let cStep = 0; cStep < 35; cStep++) {
        virtualNow += 60;
        chorusArr[2] = (cStep % 6 === 0) ? 1.15 : 0.60;
        chorusArr[28] = 0.85;
        window.livelyAudioListener(chorusArr);
      }
      const afterChorus = window.__stageMetrics();
      performance.now = realNow;

      return { firstK, verseChanges, afterVerse, afterChorus };
    })()`);
    console.log('[structure-switching]', JSON.stringify(switchResult));
    const kOrColorChanged =
      switchResult.afterChorus.activeK !== switchResult.afterVerse.activeK ||
      switchResult.afterChorus.colorMode !== switchResult.afterVerse.colorMode;
    assert(kOrColorChanged, 'Chorus contrast should trigger K or colorMode change');

    // 4.5. 144Hz sustained heavy-beat stress sequence (300 rapid heavy-kick frames)
    await cdp.evalJS(`(async () => {
      const realNow = performance.now.bind(performance);
      let virtualNow = realNow();
      performance.now = () => virtualNow;
      window.__holdStageRAF = true;

      const baseArr = new Float32Array(128);
      const kickArr = new Float32Array(128);
      for (let i = 0; i < 128; i++) {
        baseArr[i] = i <= 6 ? 0.14 : (i <= 36 ? 0.35 : 0.42);
        kickArr[i] = i <= 6 ? 1.15 : (i <= 36 ? 0.48 : 0.65);
      }

      for (let f = 0; f < 300; f++) {
        virtualNow += 6.94;
        const hitBeat = (f % 36) === 0 || (f % 36) === 1;
        window.livelyAudioListener(hitBeat ? kickArr : baseArr);
        if (typeof window.__lastStageRAF === 'function') {
          const cb = window.__lastStageRAF;
          window.__lastStageRAF = null;
          cb(virtualNow);
        }
      }

      performance.now = realNow;
      window.__holdStageRAF = false;
      if (typeof window.__lastStageRAF === 'function') {
        window.__origRAF(window.__lastStageRAF);
      }
      for (let f = 0; f < 6; f++) {
        window.livelyAudioListener(kickArr);
        await new Promise((r) => window.__origRAF(r));
      }
    })()`);

    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const pngBuf = Buffer.from(shot.data, 'base64');
    const pxAudit = analyzeScreenshotPixels(pngBuf);
    console.log('[pixel-audit]', JSON.stringify(pxAudit));

    assert(pxAudit.blackRatio >= 0.70, `Expected OLED pure black dominance (>=0.70), got ${pxAudit.blackRatio}`);
    assert(pxAudit.leftWingLit >= 20, `Left widescreen wing too sparse: ${pxAudit.leftWingLit}`);
    assert(pxAudit.rightWingLit >= 20, `Right widescreen wing too sparse: ${pxAudit.rightWingLit}`);
    assert(pxAudit.centerLit >= 20, `Center region too sparse: ${pxAudit.centerLit}`);
    assert(pxAudit.innerCoreLit >= 200, `Inner core hollowed out after heavy beats: ${pxAudit.innerCoreLit}`);
    assert(pxAudit.outerEdgeLit >= 10, `Outer 6% edge strips too sparse: ${pxAudit.outerEdgeLit}`);
    assert(pxAudit.hueSectorMask >= 7, `Expected rich multi-color RGB spectrum, mask=${pxAudit.hueSectorMask}`);

    if (process.env.CAPTURE_PREVIEW === '1' || !fs.existsSync(PREVIEW_PATH)) {
      fs.mkdirSync(path.dirname(PREVIEW_PATH), { recursive: true });
      fs.writeFileSync(PREVIEW_PATH, pngBuf);
      console.log('[preview-saved]', PREVIEW_PATH);
    }

    // 4.6. Dense bass & melody wave continuity test (no 180Hz duplicate spawn, no retract/eviction)
    const denseWaveCheck = await cdp.evalJS(`(() => {
      const realNow = performance.now.bind(performance);
      let virtualNow = realNow();
      performance.now = () => virtualNow;
      window.__holdStageRAF = true;

      const stepRAF = (dtMs) => {
        virtualNow += dtMs;
        if (typeof window.__lastStageRAF === 'function') {
          const cb = window.__lastStageRAF;
          window.__lastStageRAF = null;
          cb(virtualNow);
        }
      };

      const quietArr = new Float32Array(128);
      quietArr[10] = 0.03;
      for (let i = 0; i < 40; i++) {
        virtualNow += 50;
        window.livelyAudioListener(quietArr);
        stepRAF(0);
      }

      const preCount = window.__stageMetrics().shockwaveCount;

      const kickArr = new Float32Array(128);
      for (let i = 0; i <= 5; i++) kickArr[i] = 1.25;
      for (let i = 6; i <= 14; i++) kickArr[i] = 0.75;
      kickArr[16] = 0.45;

      virtualNow += 30;
      window.livelyAudioListener(kickArr);
      for (let f = 0; f < 6; f++) {
        stepRAF(5.55);
      }
      const afterSingleBeat180HzCount = window.__stageMetrics().shockwaveCount;

      for (let i = 0; i < 40; i++) {
        virtualNow += 50;
        window.livelyAudioListener(quietArr);
        stepRAF(0);
      }

      let peakShockwaveCount = 0;
      let peakMelodyWaveCount = 0;
      let trackedRadius = 0;
      let maxObservedRadius = 0;
      let monotonicBroken = false;
      let evictedEarly = false;

      for (let step = 0; step < 48; step++) {
        const arr = new Float32Array(128);
        const isKickStep = (step % 6) === 0;
        if (isKickStep) {
          for (let i = 0; i <= 5; i++) arr[i] = 1.3;
          for (let i = 6; i <= 14; i++) arr[i] = 0.85;
        } else {
          for (let i = 0; i <= 14; i++) arr[i] = 0.04;
        }
        arr[(step % 2 === 0) ? 16 : 36] = 0.50;

        virtualNow += 15;
        window.livelyAudioListener(arr);
        stepRAF(0);
        stepRAF(15);

        const m = window.__stageMetrics();
        if (m.shockwaveCount > peakShockwaveCount) peakShockwaveCount = m.shockwaveCount;
        if (m.melodyWaveCount > peakMelodyWaveCount) peakMelodyWaveCount = m.melodyWaveCount;

        if (m.shockwaveRadii.length > 0) {
          const oldestR = m.shockwaveRadii[0];
          if (oldestR > maxObservedRadius) maxObservedRadius = oldestR;
          if (trackedRadius > 0 && trackedRadius < 1.5) {
            if (oldestR <= trackedRadius) {
              monotonicBroken = true;
            }
          }
          trackedRadius = oldestR;
        } else if (trackedRadius > 0 && trackedRadius < 1.5) {
          evictedEarly = true;
        }
      }

      performance.now = realNow;
      window.__holdStageRAF = false;
      if (typeof window.__lastStageRAF === 'function') {
        window.__origRAF(window.__lastStageRAF);
      }
      return {
        preCount,
        afterSingleBeat180HzCount,
        peakShockwaveCount,
        peakMelodyWaveCount,
        maxObservedRadius,
        monotonicBroken,
        evictedEarly
      };
    })()`);
    console.log('[dense-wave-continuity]', JSON.stringify(denseWaveCheck));
    assert.strictEqual(denseWaveCheck.preCount, 0, 'Pre-test shockwaveCount should drain to 0');
    assert.strictEqual(denseWaveCheck.afterSingleBeat180HzCount, 1,
      `180Hz frames on one beat must spawn exactly 1 shockwave, got ${denseWaveCheck.afterSingleBeat180HzCount}`);
    assert(denseWaveCheck.peakShockwaveCount >= 4,
      `Dense bass must allow >=4 simultaneous shockwaves, got ${denseWaveCheck.peakShockwaveCount}`);
    assert(denseWaveCheck.peakMelodyWaveCount >= 2,
      `Expected simultaneous melody waves during stress test, got ${denseWaveCheck.peakMelodyWaveCount}`);
    assert(denseWaveCheck.maxObservedRadius >= 1.5,
      `Shockwave must expand past radius 1.5 without eviction, got ${denseWaveCheck.maxObservedRadius}`);
    assert.strictEqual(denseWaveCheck.monotonicBroken, false,
      'Tracked outer shockwave radius must expand monotonically without snapping back');
    assert.strictEqual(denseWaveCheck.evictedEarly, false,
      'Tracked outer shockwave must not be evicted before reaching outer screen');

    // 4.7. Smooth deceleration transition from ACTIVE -> IDLE (no speed cliff or premature freeze)
    const smoothIdleCheck = await cdp.evalJS(`(() => {
      const realNow = performance.now.bind(performance);
      let virtualNow = realNow();
      performance.now = () => virtualNow;
      window.__holdStageRAF = true;

      const stepRAF = (dtMs) => {
        virtualNow += dtMs;
        if (typeof window.__lastStageRAF === 'function') {
          const cb = window.__lastStageRAF;
          window.__lastStageRAF = null;
          cb(virtualNow);
        }
      };

      const hotArr = new Float32Array(128);
      for (let i = 0; i <= 5; i++) hotArr[i] = 1.15;
      for (let i = 6; i <= 32; i++) hotArr[i] = 0.65;
      for (let i = 60; i < 128; i++) hotArr[i] = 0.90;

      for (let f = 0; f < 30; f++) {
        hotArr[16] = (f % 2 === 0) ? 0.95 : 0.20;
        hotArr[36] = (f % 2 === 1) ? 0.95 : 0.20;
        virtualNow += 16.67;
        window.livelyAudioListener(hotArr);
        stepRAF(0);
      }

      const activePeak = window.__stageMetrics();
      const zeros = new Float32Array(128);
      let beforeFlip = activePeak;
      let atFlip = null;
      let simSkippedBeforeFlip = activePeak.simPassesSkipped;

      for (let s = 0; s < 70; s++) {
        virtualNow += 16.67;
        window.livelyAudioListener(zeros);
        stepRAF(0);
        const cur = window.__stageMetrics();
        if (cur.energyState === 'IDLE') {
          atFlip = cur;
          break;
        }
        beforeFlip = cur;
        simSkippedBeforeFlip = cur.simPassesSkipped;
      }

      for (let s = 0; s < 30; s++) {
        virtualNow += 16.67;
        window.livelyAudioListener(zeros);
        stepRAF(0);
      }
      const at500ms = window.__stageMetrics();

      for (let s = 0; s < 150; s++) {
        virtualNow += 16.67;
        window.livelyAudioListener(zeros);
        stepRAF(0);
      }
      const at3000ms = window.__stageMetrics();

      for (let s = 0; s < 90; s++) {
        virtualNow += 16.67;
        window.livelyAudioListener(zeros);
        stepRAF(0);
      }
      const at4500ms = window.__stageMetrics();

      performance.now = realNow;
      window.__holdStageRAF = false;
      if (typeof window.__lastStageRAF === 'function') {
        window.__origRAF(window.__lastStageRAF);
      }

      return {
        activePeakFlow: activePeak.smoothFlowRate,
        flowBeforeFlip: beforeFlip.smoothFlowRate,
        speedBeforeFlip: beforeFlip.smoothPhaseSpeed,
        flowAtFlip: atFlip ? atFlip.smoothFlowRate : -1,
        speedAtFlip: atFlip ? atFlip.smoothPhaseSpeed : -1,
        simSkippedDeltaAtFlip: atFlip ? (atFlip.simPassesSkipped - simSkippedBeforeFlip) : -1,
        flowAt500ms: at500ms.smoothFlowRate,
        flowAt3000ms: at3000ms.smoothFlowRate,
        idleMixAt3000ms: at3000ms.idleMix,
        flowAt4500ms: at4500ms.smoothFlowRate,
        idleMixAt4500ms: at4500ms.idleMix
      };
    })()`);
    console.log('[smooth-idle-coastdown]', JSON.stringify(smoothIdleCheck));
    assert(smoothIdleCheck.activePeakFlow > 0.30,
      `Expected active peak flow > 0.30 before silence, got ${smoothIdleCheck.activePeakFlow}`);
    assert(smoothIdleCheck.flowAtFlip > 0, 'Silence did not transition to IDLE within 70 steps');
    assert(Math.abs(smoothIdleCheck.flowAtFlip - smoothIdleCheck.flowBeforeFlip) < 0.04,
      `Flow cliff detected at ACTIVE->IDLE flip: ${smoothIdleCheck.flowBeforeFlip} -> ${smoothIdleCheck.flowAtFlip}`);
    assert(Math.abs(smoothIdleCheck.speedAtFlip - smoothIdleCheck.speedBeforeFlip) < 0.12,
      `Phase speed cliff detected at ACTIVE->IDLE flip: ${smoothIdleCheck.speedBeforeFlip} -> ${smoothIdleCheck.speedAtFlip}`);
    assert.strictEqual(smoothIdleCheck.simSkippedDeltaAtFlip, 0,
      'GPU particle simulation must not freeze on the first IDLE frame');
    assert(smoothIdleCheck.flowAt500ms > 0.12 && smoothIdleCheck.flowAt500ms < smoothIdleCheck.flowBeforeFlip,
      `Expected smooth mid-coastdown at +500ms, got ${smoothIdleCheck.flowAt500ms}`);
    assert(smoothIdleCheck.flowAt3000ms < 0.18 && smoothIdleCheck.flowAt3000ms < smoothIdleCheck.flowAt500ms,
      `Expected continued coast-down at +3000ms, got ${smoothIdleCheck.flowAt3000ms}`);
    assert(smoothIdleCheck.idleMixAt3000ms > 0.90,
      `Expected idleMix > 0.90 by +3000ms, got ${smoothIdleCheck.idleMixAt3000ms}`);
    assert(smoothIdleCheck.flowAt4500ms < 0.095,
      `Expected flow rate to settle near idle 0.075 by +4500ms, got ${smoothIdleCheck.flowAt4500ms}`);
    assert(smoothIdleCheck.idleMixAt4500ms > 0.98,
      `Expected idleMix > 0.98 by +4500ms, got ${smoothIdleCheck.idleMixAt4500ms}`);

    // 5. Silence -> IDLE fallback & zero-simulation idle optimization test
    const idleResult = await cdp.evalJS(`(async () => {
      const zeros = new Float32Array(128);
      await new Promise((r) => setTimeout(r, 900));
      window.livelyAudioListener(zeros);

      const realNow = performance.now.bind(performance);
      let virtualNow = realNow();
      performance.now = () => virtualNow;
      window.__holdStageRAF = true;

      for (let f = 0; f < 40; f++) {
        virtualNow += 35;
        if (typeof window.__lastStageRAF === 'function') {
          const cb = window.__lastStageRAF;
          window.__lastStageRAF = null;
          cb(virtualNow);
        }
      }

      performance.now = realNow;
      window.__holdStageRAF = false;
      if (typeof window.__lastStageRAF === 'function') {
        window.__origRAF(window.__lastStageRAF);
      }
      return window.__stageMetrics();
    })()`);
    assert.strictEqual(idleResult.energyState, 'IDLE', 'Silence >= 0.8s must return energyState to IDLE');
    assert(idleResult.simPassesSkipped > 0, `Idle settled stage must skip TF sim passes, got ${idleResult.simPassesSkipped}`);
    console.log('[silence-idle-zero-sim]', JSON.stringify({
      energyState: idleResult.energyState,
      simPassesRun: idleResult.simPassesRun,
      simPassesSkipped: idleResult.simPassesSkipped
    }));

    // 6. Pause / Resume playback check
    const pauseCheck = await cdp.evalJS(`(async () => {
      window.livelyWallpaperPlaybackChanged({ IsPaused: true });
      const f0 = window.__stageMetrics().framesRendered;
      await new Promise((r) => setTimeout(r, 120));
      const f1 = window.__stageMetrics().framesRendered;
      const pausedState = window.__stageMetrics().isPaused;
      window.livelyWallpaperPlaybackChanged({ IsPaused: false });
      await new Promise((r) => setTimeout(r, 90));
      await new Promise((r) => window.__origRAF(() => window.__origRAF(r)));
      const f2 = window.__stageMetrics().framesRendered;
      const resumedState = window.__stageMetrics().isPaused;
      return { pausedState, f0, f1, f2, resumedState };
    })()`);
    console.log('[pause-resume]', JSON.stringify(pauseCheck));
    assert.strictEqual(pauseCheck.pausedState, true, 'isPaused should be true after IsPaused:true');
    assert.strictEqual(pauseCheck.f1, pauseCheck.f0, 'Frames must stop advancing while paused');
    assert.strictEqual(pauseCheck.resumedState, false, 'isPaused should be false after IsPaused:false');
    assert(pauseCheck.f2 > pauseCheck.f1, 'Frames must resume advancing after unpause');

    assert.strictEqual(consoleErrors.length, 0, 'Console exceptions observed: ' + consoleErrors.join('; '));
    console.log('ALL RAINBOW LATTICE TESTS PASSED');
  } finally {
    if (cdp) cdp.close();
    if (edge && edge.proc) {
      try { edge.proc.kill('SIGKILL'); } catch (e) {}
    }
    server.close();
    if (edge && edge.tmpProfile) {
      await sleep(150);
      try { fs.rmSync(edge.tmpProfile, { recursive: true, force: true }); } catch (e) {}
    }
  }
}

runStaticAudit();
runHeadlessTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
