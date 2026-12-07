const { spawn, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const STAGES = ['illit', 'babymonster_bm', 'babymonster_full'];
const FORBIDDEN_PATTERNS = [/AudioContext/i, /webkitAudioContext/i, /getUserMedia/i, /audio-input/i, /shadowBlur/i, /Math\.random\s*\(/];

function auditStageSource(name, htmlSrc) {
  for (const pat of FORBIDDEN_PATTERNS) {
    if (pat.test(htmlSrc)) {
      throw new Error(`[${name}] Forbidden pattern ${pat} found in stages/${name}/index.html`);
    }
  }
  const drawMatch = htmlSrc.match(/function\s+drawFrostedStageLogo[\s\S]*?(?=\n\s*\/\/\s*=+|\n\s*function\s+frame)/);
  const frameMatch = htmlSrc.match(/function\s+frame\s*\([\s\S]*?<\/script>/);
  const hotCode = (drawMatch ? drawMatch[0] : '') + '\n' + (frameMatch ? frameMatch[0] : '');
  if (!hotCode.trim()) {
    throw new Error(`[${name}] Could not locate drawFrostedStageLogo/frame for static hot-loop audit`);
  }
  if (/filter\s*=\s*['"`]blur\(/i.test(hotCode)) {
    throw new Error(`[${name}] Hot-loop filter='blur(...)' detected inside drawFrostedStageLogo/frame`);
  }
}

async function testStage(name, port) {
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const fsPath = path.resolve(__dirname, '..', 'stages', name, 'index.html');
  const htmlSrc = fs.readFileSync(fsPath, 'utf8');
  auditStageSource(name, htmlSrc);

  const htmlPath = fsPath.replace(/\\/g, '/');
  const tempDir = path.join(process.env.TEMP, `edge_logo_smoke_${name}_${Date.now()}`);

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

    // Wait for page initialization & verify DOM purity + Lively playback gate
    let domCheck = null;
    for (let i = 0; i < 30; i++) {
      const res = await send('Runtime.evaluate', {
        expression: `(() => ({
          hasListener: typeof window.livelyAudioListener === 'function',
          hasPlaybackGate: typeof window.livelyWallpaperPlaybackChanged === 'function',
          hasMetrics: typeof window.__stageMetrics === 'function',
          uiCount: document.querySelectorAll('button, input, #hud, #drop-overlay').length,
          canvasCount: document.querySelectorAll('canvas').length,
          hasStage: !!document.getElementById('stage')
        }))()`,
        returnByValue: true
      });
      const v = res && res.result ? res.result.value : null;
      if (v && v.hasListener && v.hasStage) {
        domCheck = v;
        break;
      }
      await new Promise(r => setTimeout(r, 100));
    }
    if (!domCheck) throw new Error(`[${name}] Page did not initialize livelyAudioListener/#stage within 3s`);
    if (!domCheck.hasPlaybackGate) {
      throw new Error(`[${name}] Missing window.livelyWallpaperPlaybackChanged pause gate`);
    }
    if (domCheck.uiCount !== 0) {
      throw new Error(`[${name}] Expected 0 HTML UI/settings elements, found ${domCheck.uiCount}`);
    }
    if (domCheck.canvasCount !== 1) {
      throw new Error(`[${name}] Expected exactly 1 canvas (#stage), found ${domCheck.canvasCount}`);
    }

    // Pause/resume gate test + install frame timing & hot-loop blur spy
    const pauseCheck = await send('Runtime.evaluate', {
      expression: `(() => {
        window.__frameTimes = [];
        window.__hotBlurCount = 0;
        window.__collectingPerf = false;

        const desc = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'filter');
        if (desc && desc.set) {
          Object.defineProperty(CanvasRenderingContext2D.prototype, 'filter', {
            get: desc.get,
            set(val) {
              if (window.__collectingPerf && typeof val === 'string' && /blur\\s*\\(/i.test(val)) {
                window.__hotBlurCount++;
              }
              return desc.set.call(this, val);
            },
            configurable: true
          });
        }

        const origRaf = window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame = function (cb) {
          return origRaf(function (ts) {
            const t0 = performance.now();
            cb(ts);
            const dtMs = performance.now() - t0;
            if (window.__collectingPerf && window.__frameTimes.length < 20) {
              window.__frameTimes.push(dtMs);
            }
          });
        };

        window.livelyWallpaperPlaybackChanged(JSON.stringify({ IsPaused: true }));
        const pausedState = window.__stageMetrics().isPaused;
        window.livelyWallpaperPlaybackChanged(JSON.stringify({ IsPaused: false }));
        const resumedState = window.__stageMetrics().isPaused;
        return { pausedState, resumedState };
      })()`,
      returnByValue: true
    });
    const pv = pauseCheck && pauseCheck.result ? pauseCheck.result.value : null;
    if (!pv || pv.pausedState !== true || pv.resumedState !== false) {
      throw new Error(`[${name}] Pause/resume gate failed: ${JSON.stringify(pv)}`);
    }

    // Low-volume wakeup test: 0.02 across all 128 bins over ~0.6s
    for (let step = 0; step < 6; step++) {
      await send('Runtime.evaluate', {
        expression: `(() => {
          const arr = new Array(128).fill(0.02);
          window.livelyAudioListener(arr);
        })()`
      });
      await new Promise(r => setTimeout(r, 100));
    }

    const lowVolCheck = await send('Runtime.evaluate', {
      expression: `(() => {
        const c = document.getElementById('stage');
        const ctx = c.getContext('2d');
        const midBot = ctx.getImageData(Math.floor(c.width * 0.5), c.height - 1, 1, 1).data;
        const edgeMaxRGB = Math.max(midBot[0], midBot[1], midBot[2]);
        const m = window.__stageMetrics();
        return { energyState: m.energyState, edgeMaxRGB };
      })()`,
      returnByValue: true
    });
    const lv = lowVolCheck && lowVolCheck.result ? lowVolCheck.result.value : null;
    if (!lv || lv.energyState === 'IDLE') {
      throw new Error(`[${name}] Low-volume wakeup failed (energyState=${lv ? lv.energyState : 'null'})`);
    }
    if (!(lv.edgeMaxRGB > 10)) {
      throw new Error(`[${name}] Expected lit edge glow on low volume (edgeMaxRGB > 10), got ${lv.edgeMaxRGB}`);
    }

    // Low-volume (20% master volume) backing-bed check: 0.025 across all 128 bins over 0.6s
    for (let step = 0; step < 6; step++) {
      await send('Runtime.evaluate', {
        expression: `(() => { window.livelyAudioListener(new Array(128).fill(0.025)); })()`
      });
      await new Promise(r => setTimeout(r, 100));
    }
    const lowBedRes = await send('Runtime.evaluate', {
      expression: `window.__stageMetrics().bedEnv`,
      returnByValue: true
    });
    const lowBedVal = lowBedRes && lowBedRes.result ? lowBedRes.result.value : 0;
    if (!(lowBedVal > 0.35)) {
      throw new Error(`[${name}] Low-volume backing-bed check failed: bedEnv=${lowBedVal} <= 0.35`);
    }

    // Active + sub-bass kick test + collect 20 active frame render timings
    await send('Runtime.evaluate', { expression: `window.__frameTimes = []; window.__hotBlurCount = 0; window.__collectingPerf = true;` });
    for (let step = 0; step < 12; step++) {
      const isKick = step % 2 === 0;
      await send('Runtime.evaluate', {
        expression: `(() => {
          const arr = new Array(128).fill(0.22);
          if (${isKick}) {
            for (let i = 0; i < 6; i++) arr[i] = 0.65;
          }
          window.livelyAudioListener(arr);
        })()`
      });
      await new Promise(r => setTimeout(r, 100));
    }

    const activeCheck = await send('Runtime.evaluate', {
      expression: `(() => {
        const c = document.getElementById('stage');
        const ctx = c.getContext('2d');

        // Sample central logo band
        const y0 = Math.floor(c.height * 0.42);
        const h = Math.max(10, Math.floor(c.height * 0.16));
        const pix = ctx.getImageData(0, y0, c.width, h).data;
        let centerMaxRGB = 0;
        for (let i = 0; i < pix.length; i += 16) {
          const m = Math.max(pix[i], pix[i + 1], pix[i + 2]);
          if (m > centerMaxRGB) centerMaxRGB = m;
        }

        // Sample mid-bottom edge pixel and bottom-right corner pixel
        const midBot = ctx.getImageData(Math.floor(c.width * 0.5), c.height - 1, 1, 1).data;
        const cornerBR = ctx.getImageData(c.width - 1, c.height - 1, 1, 1).data;
        const edgeMaxRGB = Math.max(midBot[0], midBot[1], midBot[2]);
        const cornerMaxRGB = Math.max(cornerBR[0], cornerBR[1], cornerBR[2]);
        const m = window.__stageMetrics();
        const ft = window.__frameTimes || [];
        const avgRenderMs = ft.length > 0 ? ft.reduce((a, b) => a + b, 0) / ft.length : 999;

        return {
          centerMaxRGB, edgeMaxRGB, cornerMaxRGB,
          edgeSpeed: m.edgeSpeed, edgeTier: m.edgeTier,
          frameCount: ft.length, avgRenderMs, hotBlurCount: window.__hotBlurCount || 0
        };
      })()`,
      returnByValue: true
    });

    const resVal = activeCheck && activeCheck.result ? activeCheck.result.value : null;
    if (!resVal) throw new Error(`[${name}] Failed to evaluate active canvas pixels`);
    if (!(resVal.centerMaxRGB > 40)) {
      throw new Error(`[${name}] Expected lit logo pixels (centerMaxRGB > 40), got ${resVal.centerMaxRGB}`);
    }
    if (!(resVal.edgeMaxRGB > 20)) {
      throw new Error(`[${name}] Expected lit edge glow pixels (edgeMaxRGB > 20), got ${resVal.edgeMaxRGB}`);
    }
    if (resVal.cornerMaxRGB > resVal.edgeMaxRGB * 1.15) {
      throw new Error(`[${name}] Corner hotspot detected (cornerMaxRGB=${resVal.cornerMaxRGB} > 1.15 * edgeMaxRGB=${resVal.edgeMaxRGB})`);
    }
    if (!(resVal.edgeSpeed <= 1.3)) {
      throw new Error(`[${name}] Edge speed exceeded slow cap (edgeSpeed=${resVal.edgeSpeed} > 1.3)`);
    }
    if (resVal.hotBlurCount !== 0) {
      throw new Error(`[${name}] Hot-loop ctx.filter='blur(...)' called ${resVal.hotBlurCount} times`);
    }
    if (resVal.frameCount < 10) {
      throw new Error(`[${name}] Collected too few perf frames (${resVal.frameCount})`);
    }
    if (resVal.avgRenderMs > 6.94) {
      throw new Error(`[${name}] 144Hz budget exceeded: avgRenderMs=${resVal.avgRenderMs.toFixed(2)}ms > 6.94ms`);
    }
    if (errors.length > 0) {
      throw new Error(`[${name}] Runtime/Console errors: ${errors.join('; ')}`);
    }

    // 1. Quiet rhythmic step-by-step L->R check (after 1.0s silence)
    for (let step = 0; step < 10; step++) {
      await send('Runtime.evaluate', {
        expression: `(() => { window.livelyAudioListener(new Array(128).fill(0)); })()`
      });
      await new Promise(r => setTimeout(r, 100));
    }
    for (let burst = 0; burst < 4; burst++) {
      await send('Runtime.evaluate', {
        expression: `(() => {
          const arr = new Array(128).fill(0);
          for (let i = 18; i <= 48; i++) arr[i] = 0.045;
          window.livelyAudioListener(arr);
        })()`
      });
      await new Promise(r => setTimeout(r, 100));
      if (burst < 3) {
        await send('Runtime.evaluate', {
          expression: `(() => { window.livelyAudioListener(new Array(128).fill(0)); })()`
        });
        await new Promise(r => setTimeout(r, 120));
      }
    }
    const quietStepRes = await send('Runtime.evaluate', {
      expression: `(() => { const m = window.__stageMetrics(); return { blockLevels: m.blockLevels, choreoMode: m.choreoMode }; })()`,
      returnByValue: true
    });
    const quietVal = quietStepRes && quietStepRes.result ? quietStepRes.result.value : null;
    const quietLevels = quietVal ? quietVal.blockLevels : null;
    const quietMin = quietLevels ? Math.min(...quietLevels) : 0;
    const quietMax = quietLevels ? Math.max(...quietLevels) : 0;
    if (!quietVal || quietVal.choreoMode !== 'STEP_LR') {
      throw new Error(`[${name}] Quiet tonal intro should stay STEP_LR, got ${quietVal ? quietVal.choreoMode : 'null'}`);
    }
    if (!quietLevels || quietLevels.length < 2 || !(quietMax > quietMin + 0.08)) {
      throw new Error(`[${name}] Quiet rhythmic L->R step contrast failed: min=${quietMin.toFixed(3)}, max=${quietMax.toFixed(3)}, levels=${JSON.stringify(quietLevels)}`);
    }

    // 2. Wideband slam pulse ('Choom!') check
    for (let step = 0; step < 3; step++) {
      await send('Runtime.evaluate', {
        expression: `(() => { window.livelyAudioListener(new Array(128).fill(0.08)); })()`
      });
      await new Promise(r => setTimeout(r, 100));
    }
    await send('Runtime.evaluate', {
      expression: `(() => {
        const arr = new Array(128).fill(0.08);
        for (let i = 0; i <= 50; i++) arr[i] = 0.85;
        window.livelyAudioListener(arr);
      })()`
    });
    await new Promise(r => setTimeout(r, 100));
    const slamRes = await send('Runtime.evaluate', {
      expression: `(() => { const m = window.__stageMetrics(); return { blockLevels: m.blockLevels, slamEnv: m.slamEnv }; })()`,
      returnByValue: true
    });
    const slamVal = slamRes && slamRes.result ? slamRes.result.value : null;
    const slamMin = slamVal && slamVal.blockLevels ? Math.min(...slamVal.blockLevels) : 0;
    if (!slamVal || !(slamMin >= 0.42)) {
      throw new Error(`[${name}] Wideband slam check failed: min=${slamMin.toFixed(3)}, slamEnv=${slamVal ? slamVal.slamEnv : 'null'}, levels=${JSON.stringify(slamVal ? slamVal.blockLevels : null)}`);
    }

    // 3. Ripple non-logo clearance & spatial uniformity check
    const seenRipples = new Map();
    let lastLogoBox = null;
    for (let burst = 0; burst < 8; burst++) {
      await send('Runtime.evaluate', {
        expression: `(() => {
          const arr = new Array(128).fill(0.01);
          for (let i = 16; i <= 90; i++) arr[i] = 0.65;
          window.livelyAudioListener(arr);
        })()`
      });
      await new Promise(r => setTimeout(r, 120));
      const ripRes = await send('Runtime.evaluate', {
        expression: `(() => { const m = window.__stageMetrics(); return { ripples: m.ripples, logoBox: m.logoBox }; })()`,
        returnByValue: true
      });
      const rv = ripRes && ripRes.result ? ripRes.result.value : null;
      if (rv) {
        if (rv.logoBox) lastLogoBox = rv.logoBox;
        for (const r of (rv.ripples || [])) {
          const key = `${r.rx.toFixed(4)},${r.ry.toFixed(4)}`;
          if (!seenRipples.has(key)) seenRipples.set(key, r);
        }
      }
      await send('Runtime.evaluate', {
        expression: `(() => { window.livelyAudioListener(new Array(128).fill(0.05)); })()`
      });
      await new Promise(r => setTimeout(r, 230));
    }
    const collectedRipples = Array.from(seenRipples.values());
    if (collectedRipples.length < 4) {
      throw new Error(`[${name}] Expected >= 4 distinct ripples spawned, got ${collectedRipples.length}`);
    }
    if (!lastLogoBox) {
      throw new Error(`[${name}] Missing logoBox diagnostic metric`);
    }
    let minRx = 1, maxRx = 0, minRy = 1, maxRy = 0;
    for (const r of collectedRipples) {
      if (r.rx > lastLogoBox.x0 && r.rx < lastLogoBox.x1 && r.ry > lastLogoBox.y0 && r.ry < lastLogoBox.y1) {
        throw new Error(`[${name}] Ripple center (${r.rx.toFixed(3)}, ${r.ry.toFixed(3)}) inside logoBox ${JSON.stringify(lastLogoBox)}`);
      }
      if (r.rx < minRx) minRx = r.rx;
      if (r.rx > maxRx) maxRx = r.rx;
      if (r.ry < minRy) minRy = r.ry;
      if (r.ry > maxRy) maxRy = r.ry;
    }
    if (!(minRx < 0.45 && maxRx > 0.55 && minRy < 0.45 && maxRy > 0.55)) {
      throw new Error(`[${name}] Ripples not uniformly distributed across background quadrants: rx=[${minRx.toFixed(2)}, ${maxRx.toFixed(2)}], ry=[${minRy.toFixed(2)}, ${maxRy.toFixed(2)}]`);
    }

    // 4. Ending fade to hollow + IDLE check
    for (let step = 0; step < 12; step++) {
      await send('Runtime.evaluate', {
        expression: `(() => { window.livelyAudioListener(new Array(128).fill(0)); })()`
      });
      await new Promise(r => setTimeout(r, 100));
    }
    const idleFadeRes = await send('Runtime.evaluate', {
      expression: `(() => { const m = window.__stageMetrics(); return { energyState: m.energyState, blockLevels: m.blockLevels }; })()`,
      returnByValue: true
    });
    const idleVal = idleFadeRes && idleFadeRes.result ? idleFadeRes.result.value : null;
    const idleMax = idleVal && idleVal.blockLevels ? Math.max(...idleVal.blockLevels) : 1;
    if (!idleVal || idleVal.energyState !== 'IDLE' || !(idleMax <= 0.16)) {
      throw new Error(`[${name}] Ending fade to hollow+IDLE failed: state=${idleVal ? idleVal.energyState : 'null'}, max=${idleMax.toFixed(3)}`);
    }

    console.log(`PASS stages/${name} (avg=${resVal.avgRenderMs.toFixed(2)}ms/f, lowVolState=${lv.energyState}, edgeSpeed=${resVal.edgeSpeed.toFixed(2)}, centerMaxRGB=${resVal.centerMaxRGB}, edgeMaxRGB=${resVal.edgeMaxRGB}, cornerMaxRGB=${resVal.cornerMaxRGB}, ripples=${collectedRipples.length}, uiCount=0)`);
  } finally {
    try { ws.close(); } catch (_) {}
    cleanup();
  }
}

async function main() {
  for (let i = 0; i < STAGES.length; i++) {
    await testStage(STAGES[i], 9335 + i);
  }
  console.log('ALL 3 LOGO STAGE SMOKE TESTS PASSED');
  process.exit(0);
}

main().catch(err => {
  console.error('Logo stage smoke test failed:', err);
  process.exit(1);
});
