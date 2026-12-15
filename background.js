// No Distraction — Personal build (Brave/Chromium only)
// Service worker: panel toggle, tab-capture stream ids, offscreen audio document, per-tab state.

const DEFAULTS = { gain: 1, enhance: 0, focus: false, scrollbars: true, black: false, radius: 0 };
const RESTRICTED = /^(chrome|brave|edge|about|devtools|chrome-extension|view-source|chrome-search|chrome-untrusted):/i;

let creatingOffscreen = null;
let lastError = '';

function friendlyError(text) {
  const t = String(text || '');
  if (/not been invoked|activeTab/i.test(t)) {
    return 'Brave has not given this extension access to the tab yet. Click the No Distraction toolbar icon on this tab, then press Start boosting. (' + t + ')';
  }
  return t;
}

async function offscreenContexts() {
  if (!chrome.runtime.getContexts) return [];
  try {
    return await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  } catch (_) {
    return [];
  }
}

async function ensureOffscreen() {
  const existing = await offscreenContexts();
  if (existing.length) return;
  if (creatingOffscreen) return creatingOffscreen;
  creatingOffscreen = chrome.offscreen
    .createDocument({
      url: 'offscreen.html',
      reasons: ['AUDIO_PLAYBACK'],
      justification: 'Play captured tab audio through a boosted, limited Web Audio graph.'
    })
    .catch((err) => {
      const text = String((err && err.message) || err);
      if (!/single offscreen/i.test(text)) throw err;
    });
  try {
    await creatingOffscreen;
  } finally {
    creatingOffscreen = null;
  }
}

async function askOffscreen(type, payload) {
  await ensureOffscreen();
  try {
    const reply = await chrome.runtime.sendMessage(Object.assign({ target: 'offscreen', type }, payload || {}));
    return reply || { ok: false, error: 'NO_REPLY' };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
}

async function audioStatus() {
  const contexts = await offscreenContexts();
  if (!contexts.length) return { active: false, tabId: null, gain: null, enhance: null, rms: 0 };
  try {
    const reply = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'status' });
    if (reply && reply.ok) return reply.state;
  } catch (_) {}
  return { active: false, tabId: null, gain: null, enhance: null, rms: 0 };
}

async function getSettings() {
  const stored = await chrome.storage.local.get('nd_settings');
  return Object.assign({}, DEFAULTS, stored.nd_settings || {});
}

async function setSettings(patch) {
  const next = Object.assign(await getSettings(), patch || {});
  await chrome.storage.local.set({ nd_settings: next });
  return next;
}

async function updateBadge() {
  const state = await audioStatus();
  const on = !!state.active;
  try {
    await chrome.action.setBadgeText({ text: on ? 'ON' : '' });
    if (on) await chrome.action.setBadgeBackgroundColor({ color: '#5DF1C6' });
  } catch (_) {}
  return on;
}

async function startAudio(tabId) {
  if (!tabId) return { ok: false, error: 'NO_TAB' };
  const settings = await getSettings();
  let streamId;
  try {
    streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  } catch (err) {
    lastError = friendlyError((err && err.message) || err);
    return { ok: false, error: lastError, code: 'CAPTURE_DENIED' };
  }
  const reply = await askOffscreen('start', { streamId, tabId, gain: settings.gain, enhance: settings.enhance });
  lastError = reply && reply.ok ? '' : String((reply && reply.error) || 'capture failed');
  await updateBadge();
  return reply;
}

async function stopAudio() {
  const reply = await askOffscreen('stop');
  await updateBadge();
  return reply;
}

async function togglePanel(tabId) {
  if (!tabId) return;
  const message = { target: 'content', type: 'nd:toggle' };
  try {
    await chrome.tabs.sendMessage(tabId, message);
    return;
  } catch (_) {}
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    await new Promise((resolve) => setTimeout(resolve, 150));
    await chrome.tabs.sendMessage(tabId, message);
  } catch (err) {
    try {
      await chrome.action.setBadgeText({ tabId, text: '!' });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: '#F5A623' });
      await chrome.action.setTitle({ tabId, title: 'No Distraction cannot open on this page (browser pages are off limits)' });
    } catch (_) {}
  }
}

chrome.action.onClicked.addListener((tab) => {
  if (tab && tab.id) togglePanel(tab.id);
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-panel') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && tab.id) togglePanel(tab.id);
});

chrome.runtime.onInstalled.addListener(async () => {
  const settings = await getSettings();
  await chrome.storage.local.set({ nd_settings: settings });
  updateBadge();
});

chrome.runtime.onStartup.addListener(() => updateBadge());

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;
  if (msg.target === 'offscreen') return false;

  // Messages from the offscreen engine (fire and forget). Everything else the
  // panel sends also carries target 'background', so only these two types stop here.
  if (msg.target === 'background' && (msg.type === 'nd:level' || msg.type === 'nd:ended')) {
    if (msg.type === 'nd:level' && msg.tabId) {
      chrome.tabs
        .sendMessage(msg.tabId, { target: 'content', type: 'nd:level', rms: msg.rms, peak: msg.peak })
        .catch(() => {});
    }
    if (msg.type === 'nd:ended' && msg.tabId) {
      updateBadge();
      chrome.tabs.sendMessage(msg.tabId, { target: 'content', type: 'nd:audio-ended' }).catch(() => {});
    }
    return false;
  }

  const tabId = sender && sender.tab ? sender.tab.id : null;

  (async () => {
    try {
      switch (msg.type) {
        case 'nd:hello': {
          const settings = await getSettings();
          const state = await audioStatus();
          let tab = null;
          if (tabId) tab = await chrome.tabs.get(tabId).catch(() => null);
          sendResponse({
            ok: true,
            settings,
            audio: {
              active: !!(state.active && state.tabId === tabId),
              tabId: state.tabId || null,
              gain: typeof state.gain === 'number' ? state.gain : settings.gain,
              enhance: typeof state.enhance === 'number' ? state.enhance : settings.enhance
            },
            muted: !!(tab && tab.mutedInfo && tab.mutedInfo.muted),
            restricted: !!(tab && RESTRICTED.test(tab.url || ''))
          });
          break;
        }
        case 'nd:diag': {
          const state = await audioStatus();
          const mine = !!(state.active && state.tabId === tabId);
          sendResponse({
            ok: true,
            capture: mine ? 'capturing' : lastError ? 'error' : 'idle',
            error: mine ? '' : lastError,
            appliedGain: mine ? state.appliedGain : null,
            enhance: mine ? state.enhance : null,
            hp: mine ? state.hp : null,
            presenceDb: mine ? state.presenceDb : null,
            rms: mine ? state.rms : 0,
            ctxState: state.ctxState || 'none',
            elsewhere: !!(state.active && state.tabId !== tabId)
          });
          break;
        }
        case 'nd:toggle-audio': {
          const state = await audioStatus();
          if (state.active && state.tabId === tabId) {
            const reply = await stopAudio();
            sendResponse(Object.assign({ ok: true, active: false }, reply));
          } else {
            const reply = await startAudio(tabId);
            sendResponse(Object.assign({ ok: !!(reply && reply.ok), active: !!(reply && reply.ok) }, reply));
          }
          break;
        }
        case 'nd:set-gain': {
          const value = Math.min(5, Math.max(1, Number(msg.value) || 1));
          await setSettings({ gain: value });
          const reply = await askOffscreen('set-gain', { gain: value });
          sendResponse(Object.assign({ ok: true, gain: value }, reply));
          break;
        }
        case 'nd:set-enhance': {
          const value = Math.min(3, Math.max(0, Math.round(Number(msg.value) || 0)));
          await setSettings({ enhance: value });
          const reply = await askOffscreen('set-enhance', { enhance: value });
          sendResponse(Object.assign({ ok: true, enhance: value }, reply));
          break;
        }
        case 'nd:save-settings': {
          const settings = await setSettings(msg.settings || {});
          sendResponse({ ok: true, settings });
          break;
        }
        case 'nd:unmute-tab': {
          if (tabId) await chrome.tabs.update(tabId, { muted: false }).catch(() => {});
          sendResponse({ ok: true });
          break;
        }
        case 'nd:focus-frames': {
          if (tabId) {
            chrome.tabs
              .sendMessage(tabId, {
                target: 'content',
                type: msg.on ? 'nd:focus-apply' : 'nd:focus-release',
                on: !!msg.on,
                radius: Number(msg.radius) || 0
              })
              .catch(() => {});
          }
          sendResponse({ ok: true });
          break;
        }
        case 'nd:close-panel': {
          if (tabId) chrome.tabs.sendMessage(tabId, { target: 'content', type: 'nd:close' }).catch(() => {});
          sendResponse({ ok: true });
          break;
        }
        default:
          sendResponse({ ok: false, error: 'UNKNOWN' });
      }
    } catch (err) {
      sendResponse({ ok: false, error: String((err && err.message) || err) });
    }
  })();

  return true;
});

chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (info.status !== 'complete') return;
  const state = await audioStatus();
  if (state.active && state.tabId === tabId) {
    // The captured stream dies with the old document; re-arm on the new one.
    const reply = await startAudio(tabId);
    if (!reply || !reply.ok) {
      chrome.tabs.sendMessage(tabId, { target: 'content', type: 'nd:audio-ended' }).catch(() => {});
    }
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const state = await audioStatus();
  if (state.active && state.tabId === tabId) await stopAudio();
});
