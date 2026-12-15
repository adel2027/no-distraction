// No Distraction — Personal build
// In-page overlay panel (shadow DOM) + focus mode. Runs in every frame; only the
// top frame shows the panel, sub-frames only take focus-mode orders.

(function () {
  const HOST_ID = 'nd-personal-root';
  const IS_TOP = window.top === window;

  if (window.__ndPersonalLoaded) return;
  window.__ndPersonalLoaded = true;

  const DEFAULTS = { gain: 1, enhance: 0, focus: false, scrollbars: true, black: false, radius: 0 };

  const state = {
    settings: Object.assign({}, DEFAULTS),
    open: false,
    audioActive: false,
    audioBusy: false,
    audioError: '',
    restricted: false,
    muted: false,
    videoFound: true
  };

  /* Page-level effects: focus mode, scrollbars, black background, radius */

  const PAGE_STYLE_ID = 'nd-page-style';

  function ensurePageStyle() {
    let el = document.getElementById(PAGE_STYLE_ID);
    if (el) return el;
    el = document.createElement('style');
    el.id = PAGE_STYLE_ID;
    el.textContent = [
      'html[data-nd-focus="1"] [data-nd-hidden="1"] { display: none !important; }',
      'html[data-nd-focus="1"] body { overflow: hidden !important; background: #000 !important; }',
      'html[data-nd-focus="1"] { background: #000 !important; overflow: hidden !important; }',
      'html[data-nd-scrollbars="1"], html[data-nd-scrollbars="1"] body { overflow: hidden !important; scrollbar-width: none !important; -ms-overflow-style: none !important; }',
      'html[data-nd-scrollbars="1"]::-webkit-scrollbar, html[data-nd-scrollbars="1"] body::-webkit-scrollbar, html[data-nd-scrollbars="1"] *::-webkit-scrollbar { width: 0 !important; height: 0 !important; display: none !important; }',
      'html[data-nd-black="1"], html[data-nd-black="1"] body { background: #000 !important; }',
      '[data-nd-video="1"] { border-radius: var(--nd-video-radius, 0px) !important; overflow: hidden !important; }',
      'html[data-nd-focus="1"] [data-nd-video="1"] { max-height: 100vh !important; }'
    ].join('\n');
    (document.head || document.documentElement).appendChild(el);
    return el;
  }

  function pickVideo() {
    const videos = Array.from(document.querySelectorAll('video'));
    if (!videos.length) return null;
    let best = null;
    let bestScore = -1;
    for (const video of videos) {
      const rect = video.getBoundingClientRect();
      const area = Math.max(0, rect.width) * Math.max(0, rect.height);
      const playing = !video.paused && !video.ended && video.readyState > 2;
      const score = area * (playing ? 1.6 : 1) + (video.currentSrc ? 1 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = video;
      }
    }
    return best;
  }

  function clearHidden() {
    document.querySelectorAll('[data-nd-hidden="1"]').forEach((el) => el.removeAttribute('data-nd-hidden'));
    document.querySelectorAll('[data-nd-video="1"]').forEach((el) => el.removeAttribute('data-nd-video'));
    document.documentElement.removeAttribute('data-nd-focus');
  }

  function applyFocus() {
    ensurePageStyle();
    clearHidden();
    const video = pickVideo();
    if (!video) {
      state.videoFound = false;
      render();
      return false;
    }
    state.videoFound = true;
    let node = video;
    while (node && node.parentElement && node !== document.documentElement) {
      const parent = node.parentElement;
      for (const sibling of Array.from(parent.children)) {
        if (sibling === node) continue;
        if (sibling.id === HOST_ID || sibling.id === PAGE_STYLE_ID) continue;
        const tag = sibling.tagName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'META') continue;
        sibling.setAttribute('data-nd-hidden', '1');
      }
      node = parent;
    }
    document.documentElement.setAttribute('data-nd-focus', '1');
    video.setAttribute('data-nd-video', '1');
    document.documentElement.style.setProperty('--nd-video-radius', state.settings.radius + 'px');
    render();
    return true;
  }

  function releaseFocus() {
    clearHidden();
    render();
  }

  function applyPassive() {
    ensurePageStyle();
    const root = document.documentElement;
    if (state.settings.scrollbars) root.setAttribute('data-nd-scrollbars', '1');
    else root.removeAttribute('data-nd-scrollbars');
    if (state.settings.black) root.setAttribute('data-nd-black', '1');
    else root.removeAttribute('data-nd-black');
    root.style.setProperty('--nd-video-radius', state.settings.radius + 'px');
  }

  function applyEverything() {
    applyPassive();
    if (state.settings.focus) applyFocus();
    else releaseFocus();
  }

  // Sub-frames: no panel, only focus orders from the top frame.
  if (!IS_TOP) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg || msg.target !== 'content') return;
      if (msg.type === 'nd:focus-apply') {
        state.settings.focus = !!msg.on;
        state.settings.radius = Number(msg.radius) || 0;
        applyEverything();
      }
      if (msg.type === 'nd:focus-release') {
        state.settings.focus = false;
        applyEverything();
      }
    });
    return;
  }

  /* Panel */

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    [hidden] { display: none !important; }
    .panel {
      width: 348px;
      background: #101A29;
      color: #E8EEF7;
      font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
      font-size: 13px;
      line-height: 1.35;
      border-radius: 20px;
      overflow: hidden;
      border: 1px solid rgba(93, 241, 198, 0.16);
      box-shadow: 0 22px 60px rgba(0, 0, 0, 0.55), 0 2px 8px rgba(0, 0, 0, 0.4);
    }
    header {
      display: flex; align-items: center; gap: 10px;
      padding: 14px 16px 13px;
      background: linear-gradient(180deg, #14213A 0%, #101A29 100%);
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
    }
    .logo {
      width: 10px; height: 10px; border-radius: 50%;
      background: #5DF1C6; box-shadow: 0 0 10px rgba(93, 241, 198, 0.8);
      flex: none;
    }
    .titles { display: flex; flex-direction: column; gap: 1px; flex: 1; min-width: 0; }
    .titles h1 { font-size: 13px; font-weight: 600; letter-spacing: 0.2px; color: #F2F7FF; }
    .titles span { font-size: 10px; color: #7E93AE; letter-spacing: 0.04em; }
    .pill {
      font-size: 9px; letter-spacing: 0.14em; font-weight: 600;
      color: #5DF1C6; border: 1px solid rgba(93, 241, 198, 0.35);
      background: rgba(93, 241, 198, 0.08); padding: 3px 7px; border-radius: 999px;
    }
    .icon-btn {
      width: 26px; height: 26px; border-radius: 9px; border: 0; cursor: pointer;
      background: transparent; color: #8FA3BF; font-size: 17px; line-height: 1;
      display: flex; align-items: center; justify-content: center;
    }
    .icon-btn:hover { background: rgba(255, 255, 255, 0.06); color: #fff; }
    .body { padding: 12px; display: flex; flex-direction: column; gap: 10px; }
    .card {
      background: #1E2E44; border-radius: 15px; padding: 12px 13px 13px;
      border: 1px solid rgba(255, 255, 255, 0.045);
    }
    .card-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 9px; }
    .card-head .label {
      font-size: 10px; letter-spacing: 0.15em; text-transform: uppercase;
      color: #8FA3BF; font-weight: 600;
    }
    .card-head .hint { font-size: 9.5px; color: #5C718C; letter-spacing: 0.06em; text-transform: uppercase; }
    .row { display: flex; align-items: center; justify-content: space-between; padding: 5px 0; }
    .row > span:first-child { font-size: 12.5px; color: #D7E2F0; }
    .row .value { font-size: 12px; color: #5DF1C6; font-variant-numeric: tabular-nums; }
    .switch {
      width: 36px; height: 21px; border-radius: 999px; border: 0; cursor: pointer;
      background: #2B3E59; position: relative; flex: none; transition: background 0.16s ease;
    }
    .switch::after {
      content: ""; position: absolute; top: 3px; left: 3px; width: 15px; height: 15px;
      border-radius: 50%; background: #93A7C0; transition: transform 0.16s ease, background 0.16s ease;
    }
    .switch[aria-pressed="true"] { background: #5DF1C6; }
    .switch[aria-pressed="true"]::after { transform: translateX(15px); background: #0B1420; }
    input[type="range"] {
      -webkit-appearance: none; appearance: none; width: 100%; height: 4px; margin: 8px 0 2px;
      border-radius: 3px; outline: none; cursor: pointer;
      background: linear-gradient(90deg, var(--accent, #5DF1C6) 0%, var(--accent, #5DF1C6) var(--p, 0%), #2B3E59 var(--p, 0%), #2B3E59 100%);
    }
    input[type="range"]::-webkit-slider-thumb {
      -webkit-appearance: none; width: 15px; height: 15px; border-radius: 50%;
      background: #F4F9FF; border: 2px solid var(--accent, #5DF1C6); cursor: pointer;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45);
    }
    .gain-display { display: flex; align-items: baseline; gap: 4px; margin-bottom: 2px; }
    .gain-display .num {
      font-size: 30px; font-weight: 650; letter-spacing: -0.02em; color: #F2F7FF;
      font-variant-numeric: tabular-nums; line-height: 1;
    }
    .gain-display .pct { font-size: 15px; color: #8FA3BF; font-weight: 500; }
    .gain-display .db {
      margin-left: auto; font-size: 10.5px; color: #7E93AE; letter-spacing: 0.04em;
      font-variant-numeric: tabular-nums;
    }
    .chips { display: flex; gap: 6px; margin: 10px 0 0; }
    .chip {
      flex: 1; border: 1px solid rgba(255, 255, 255, 0.09); background: rgba(255, 255, 255, 0.03);
      color: #B7C6D9; font-size: 10.5px; padding: 5px 0; border-radius: 8px; cursor: pointer;
      font-variant-numeric: tabular-nums;
    }
    .chip:hover { border-color: rgba(93, 241, 198, 0.4); color: #EAF3FF; }
    .chip[data-on="1"] { background: rgba(93, 241, 198, 0.14); border-color: rgba(93, 241, 198, 0.55); color: #5DF1C6; }
    .warn {
      display: flex; gap: 7px; align-items: flex-start; margin-top: 10px;
      background: rgba(245, 166, 35, 0.13); border: 1px solid rgba(245, 166, 35, 0.4);
      color: #F7C978; border-radius: 10px; padding: 8px 9px; font-size: 11px; line-height: 1.35;
    }
    .warn strong { color: #FFD79A; font-weight: 600; }
    .primary {
      width: 100%; margin-top: 11px; height: 35px; border: 0; border-radius: 11px; cursor: pointer;
      background: #5DF1C6; color: #08131F; font-size: 12.5px; font-weight: 650; letter-spacing: 0.01em;
    }
    .primary:hover { filter: brightness(1.06); }
    .primary[data-active="1"] {
      background: rgba(93, 241, 198, 0.1); color: #5DF1C6;
      border: 1px solid rgba(93, 241, 198, 0.45);
    }
    .primary:disabled { opacity: 0.55; cursor: default; }
    .meter { height: 5px; border-radius: 3px; background: #0C1626; overflow: hidden; margin-top: 10px; }
    .meter i { display: block; height: 100%; width: 0%; background: #5DF1C6; transition: width 90ms linear; }
    .meter i.hot { background: #F5A623; }
    .note { font-size: 10.5px; color: #7E93AE; margin-top: 8px; line-height: 1.4; }
    .note.err { color: #F2A08B; }
    .segmented { display: flex; gap: 6px; margin-top: 9px; }
    .segmented button {
      flex: 1; border: 1px solid rgba(255, 255, 255, 0.09); background: rgba(255, 255, 255, 0.03);
      color: #B7C6D9; font-size: 11px; padding: 6px 0; border-radius: 9px; cursor: pointer;
    }
    .segmented button[data-on="1"] {
      background: rgba(93, 241, 198, 0.14); border-color: rgba(93, 241, 198, 0.55); color: #5DF1C6;
    }
    .segmented button:disabled { opacity: 0.4; cursor: default; }
    .diag { margin-top: 8px; padding: 7px 9px; border-radius: 9px; background: #0C1626; border: 1px solid rgba(255,255,255,0.06); font: 10px/1.45 ui-monospace, Consolas, monospace; color: #8FA3BF; word-break: break-word; }
    .diag b { color: #D7E2F0; font-weight: 600; }
    .diag.cap b.st { color: #5DF1C6; }
    .diag.err b.st { color: #F2A08B; }
    .foot-note { font-size: 10px; color: #6A7F99; margin-top: 9px; line-height: 1.4; }
    .compact {
      display: flex; gap: 10px; align-items: flex-start; background: #16263A;
      border: 1px dashed rgba(143, 163, 191, 0.35); border-radius: 13px; padding: 11px 12px;
    }
    .compact .dot { width: 8px; height: 8px; border-radius: 50%; background: #6A7F99; margin-top: 5px; flex: none; }
    .compact b { display: block; font-size: 12.5px; color: #DCE6F3; font-weight: 600; margin-bottom: 2px; }
    .compact span { font-size: 10.5px; color: #7E93AE; line-height: 1.4; }
    footer {
      padding: 9px 16px 11px; font-size: 9.5px; color: #55697F; letter-spacing: 0.05em;
      border-top: 1px solid rgba(255, 255, 255, 0.05); background: #0D1725;
    }
  `;

  const PANEL_HTML = `
    <div class="panel" role="dialog" aria-label="No Distraction">
      <header>
        <span class="logo"></span>
        <div class="titles">
          <h1>No Distraction</h1>
          <span>Focus + audio</span>
        </div>
        <span class="pill">LOCAL</span>
        <button class="icon-btn" data-act="close" title="Close (Alt+D)">&#215;</button>
      </header>
      <div class="body">
        <section class="card">
          <div class="card-head"><span class="label">Focus</span><span class="hint">page</span></div>
          <div class="row"><span>Video only</span><button class="switch" data-toggle="focus" aria-pressed="false"></button></div>
          <div class="row"><span>Hide scrollbars</span><button class="switch" data-toggle="scrollbars" aria-pressed="false"></button></div>
          <div class="row"><span>Black background</span><button class="switch" data-toggle="black" aria-pressed="false"></button></div>
          <div class="row"><span>Video corners</span><span class="value" id="radiusValue">0 px</span></div>
          <input type="range" id="radius" min="0" max="32" step="2" value="0" />
        </section>

        <section class="card" id="audioCard">
          <div class="card-head"><span class="label">Audio boost</span><span class="hint">this tab</span></div>
          <div id="audioBody">
            <div class="gain-display">
              <span class="num" id="gainNum">100</span>
              <span class="pct">%</span>
              <span class="db" id="gainDb">0.0 dB</span>
            </div>
            <input type="range" id="gain" min="100" max="500" step="25" value="100" />
            <div class="chips" id="chips">
              <button class="chip" data-gain="100">100</button>
              <button class="chip" data-gain="150">150</button>
              <button class="chip" data-gain="200">200</button>
              <button class="chip" data-gain="300">300</button>
              <button class="chip" data-gain="400">400</button>
              <button class="chip" data-gain="500">500</button>
            </div>
            <div class="warn" id="warn" hidden>
              <span>&#9888;</span>
              <span><strong>High gain.</strong> Above 300% quiet recordings get loud fast. Start lower and raise it slowly.</span>
            </div>
            <button class="primary" id="audioBtn" data-active="0">Start boosting</button>
            <div class="meter"><i id="meterFill"></i></div>
            <div class="diag" id="diag">capture: <b class="st">idle</b></div>
            <div class="note" id="audioNote">Boost needs Brave or another Chromium browser. Audio is processed in this browser only.</div>
          </div>
          <div class="compact" id="compact" hidden>
            <span class="dot"></span>
            <div>
              <b>No audio on this page</b>
              <span id="compactText">Nothing is playing in this tab, or the page does not allow capture.</span>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="card-head"><span class="label">Voice enhance</span><span class="hint">speech</span></div>
          <div class="row"><span>Clean up voices</span><button class="switch" data-toggle="enhance" aria-pressed="false"></button></div>
          <div class="segmented" id="levels">
            <button data-level="1">Light</button>
            <button data-level="2">Standard</button>
            <button data-level="3">Strong</button>
          </div>
          <p class="foot-note">High-pass, presence lift and a compressor. Built for speech; music can sound thinner.</p>
        </section>
      </div>
      <footer>Personal build &mdash; not for the stores</footer>
    </div>
  `;

  let host = null;
  let shadow = null;

  function buildPanel() {
    host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'all: initial; position: fixed; top: 18px; right: 18px; z-index: 2147483647; display: block;';
    shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    shadow.appendChild(style);
    const wrapper = document.createElement('div');
    wrapper.innerHTML = PANEL_HTML;
    shadow.appendChild(wrapper);
    (document.body || document.documentElement).appendChild(host);
    wire();
  }

  function $(sel) {
    return shadow.querySelector(sel);
  }

  function wire() {
    $('[data-act="close"]').addEventListener('click', () => closePanel());

    shadow.querySelectorAll('[data-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-toggle');
        if (key === 'enhance') {
          setEnhance(state.settings.enhance > 0 ? 0 : 2);
          return;
        }
        state.settings[key] = !state.settings[key];
        persist();
        if (key === 'focus') {
          if (state.settings.focus) applyFocus();
          else releaseFocus();
          broadcastFocus();
        } else {
          applyPassive();
        }
        render();
      });
    });

    const radius = $('#radius');
    radius.addEventListener('input', () => {
      state.settings.radius = Number(radius.value);
      applyPassive();
      render();
      persist();
      broadcastFocus();
    });

    const gain = $('#gain');
    gain.addEventListener('input', () => {
      const value = Number(gain.value);
      state.settings.gain = value / 100;
      renderGain();
      persist();
      setGainSoon(value / 100);
    });

    shadow.querySelectorAll('.chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const value = Number(chip.getAttribute('data-gain'));
        state.settings.gain = value / 100;
        $('#gain').value = String(value);
        renderGain();
        persist();
        setGainSoon(value / 100);
      });
    });

    $('#audioBtn').addEventListener('click', toggleAudio);

    shadow.querySelectorAll('#levels button').forEach((btn) => {
      btn.addEventListener('click', () => setEnhance(Number(btn.getAttribute('data-level'))));
    });
  }

  let gainTimer = null;
  function setGainSoon(gainValue) {
    if (gainTimer) clearTimeout(gainTimer);
    gainTimer = setTimeout(() => {
      chrome.runtime.sendMessage({ target: 'background', type: 'nd:set-gain', value: gainValue }).catch(() => {});
    }, 140);
  }

  function setEnhance(level) {
    state.settings.enhance = level;
    persist();
    render();
    chrome.runtime.sendMessage({ target: 'background', type: 'nd:set-enhance', value: level }).catch(() => {});
  }

  let persistTimer = null;
  function persist() {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      chrome.runtime
        .sendMessage({ target: 'background', type: 'nd:save-settings', settings: state.settings })
        .catch(() => {});
    }, 200);
  }

  function broadcastFocus() {
    chrome.runtime
      .sendMessage({ target: 'background', type: 'nd:focus-frames', on: state.settings.focus, radius: state.settings.radius })
      .catch(() => {});
  }

  async function toggleAudio() {
    if (state.audioBusy) return;
    state.audioBusy = true;
    state.audioError = '';
    render();
    let reply = null;
    try {
      reply = await chrome.runtime.sendMessage({ target: 'background', type: 'nd:toggle-audio' });
    } catch (err) {
      reply = { ok: false, error: String((err && err.message) || err) };
    }
    state.audioBusy = false;
    state.audioActive = !!(reply && reply.active);
    if (!state.audioActive && reply && reply.error) state.audioError = reply.error;
    render();
  }

  function renderDiag(d) {
    const el = $('#diag');
    if (!el) return;
    el.classList.toggle('cap', d.capture === 'capturing');
    el.classList.toggle('err', d.capture === 'error');
    const esc = (v) => String(v).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
    let html = 'capture: <b class="st">' + d.capture + '</b>';
    if (d.capture === 'capturing') {
      const lv = ['off', 'light', 'standard', 'strong'][d.enhance] || 'off';
      html += '<br>applied gain: <b>' + Number(d.appliedGain).toFixed(2) + 'x</b> (' + Math.round(d.appliedGain * 100) + '%)' +
        '<br>enhance: <b>' + lv + '</b>' + (d.enhance > 0 ? ' (hp ' + Math.round(d.hp) + ' Hz, +' + Number(d.presenceDb).toFixed(1) + ' dB)' : '') +
        '<br>output level: <b>' + Number(d.rms).toFixed(3) + '</b> &middot; engine: ' + d.ctxState;
    } else if (d.capture === 'error') {
      html += '<br>error: ' + esc(d.error);
    } else if (d.elsewhere) {
      html += '<br>another tab is being captured; Start here switches to this tab';
    }
    html += '<br>panel gain setting: ' + Math.round(state.settings.gain * 100) + '%';
    el.innerHTML = html;
  }

  let diagTimer = null;
  async function pollDiag() {
    if (!state.open || !shadow) return;
    try {
      const d = await chrome.runtime.sendMessage({ target: 'background', type: 'nd:diag' });
      if (d && d.ok) {
        const was = state.audioActive;
        state.audioActive = d.capture === 'capturing';
        renderDiag(d);
        if (was !== state.audioActive) render();
      }
    } catch (err) {
      renderDiag({ capture: 'error', error: 'extension was reloaded: refresh this tab. ' + String((err && err.message) || err) });
    }
  }

  function fmtDb(gain) {
    const db = 20 * Math.log10(gain);
    return (db >= 0 ? '+' : '') + db.toFixed(1) + ' dB';
  }

  function renderGain() {
    const percent = Math.round(state.settings.gain * 100);
    const hot = percent >= 300;
    $('#gainNum').textContent = String(percent);
    $('#gainDb').textContent = fmtDb(state.settings.gain);
    const slider = $('#gain');
    slider.value = String(percent);
    slider.style.setProperty('--p', ((percent - 100) / 400) * 100 + '%');
    slider.style.setProperty('--accent', hot ? '#F5A623' : '#5DF1C6');
    $('#warn').hidden = !hot;
    shadow.querySelectorAll('.chip').forEach((chip) => {
      chip.setAttribute('data-on', Number(chip.getAttribute('data-gain')) === percent ? '1' : '0');
    });
    $('#meterFill').classList.toggle('hot', hot);
  }

  function render() {
    if (!shadow) return;
    const settings = state.settings;

    shadow.querySelectorAll('[data-toggle]').forEach((btn) => {
      const key = btn.getAttribute('data-toggle');
      const on = key === 'enhance' ? settings.enhance > 0 : !!settings[key];
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    $('#radius').value = String(settings.radius);
    $('#radiusValue').textContent = settings.radius + ' px';

    shadow.querySelectorAll('#levels button').forEach((btn) => {
      btn.setAttribute('data-on', Number(btn.getAttribute('data-level')) === settings.enhance ? '1' : '0');
    });

    renderGain();

    const noAudio = state.restricted;
    $('#audioBody').hidden = noAudio;
    $('#compact').hidden = !noAudio;
    if (noAudio) {
      $('#compactText').textContent = 'Browser pages do not allow audio capture. Focus controls still work here.';
    }

    const btn = $('#audioBtn');
    btn.disabled = state.audioBusy;
    btn.textContent = state.audioBusy ? 'Working...' : state.audioActive ? '\u25A0 Stop boosting (running)' : 'Start boosting';
    btn.setAttribute('data-active', state.audioActive ? '1' : '0');

    const note = $('#audioNote');
    note.classList.toggle('err', !!state.audioError);
    if (state.audioError) note.textContent = state.audioError;
    else if (state.muted) note.textContent = 'This tab is muted in the browser - unmute it to hear the boost.';
    else if (state.audioActive) note.textContent = 'Boosting this tab. Closing the tab or leaving the page stops it.';
    else note.textContent = 'Boost runs in this browser only, up to 500%. A limiter keeps the loudest parts from clipping.';

    if (settings.focus && !state.videoFound) {
      note.classList.add('err');
      note.textContent = 'No video found on this page for video-only mode.';
    }
  }

  function openPanel() {
    if (!host) buildPanel();
    host.style.display = 'block';
    state.open = true;
    applyPassive();
    render();
    pollDiag();
    if (diagTimer) clearInterval(diagTimer);
    diagTimer = setInterval(pollDiag, 600);
  }

  function closePanel() {
    if (host) host.style.display = 'none';
    state.open = false;
    if (diagTimer) clearInterval(diagTimer);
    diagTimer = null;
  }

  function togglePanel() {
    if (state.open) closePanel();
    else openPanel();
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.target !== 'content') return;
    if (msg.type === 'nd:toggle') togglePanel();
    if (msg.type === 'nd:close') closePanel();
    if (msg.type === 'nd:level') {
      const fill = $('#meterFill');
      if (!fill) return;
      const level = Math.min(1, Math.max(0, (msg.rms || 0) * 6));
      fill.style.width = Math.round(level * 100) + '%';
    }
    if (msg.type === 'nd:audio-ended') {
      state.audioActive = false;
      render();
      pollDiag();
    }
  });

  (async function boot() {
    try {
      const reply = await chrome.runtime.sendMessage({ target: 'background', type: 'nd:hello' });
      if (reply && reply.ok) {
        state.settings = Object.assign({}, DEFAULTS, reply.settings || {});
        state.audioActive = !!(reply.audio && reply.audio.active);
        state.muted = !!reply.muted;
        state.restricted = !!reply.restricted;
      }
    } catch (_) {}

    applyPassive();
    if (state.settings.focus) {
      let tries = 0;
      const timer = setInterval(() => {
        tries += 1;
        if (applyFocus() || tries > 10) clearInterval(timer);
      }, 700);
    }
  })();

})();
