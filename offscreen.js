// Audio engine. Runs in an offscreen document so the Web Audio graph survives
// the service worker going idle.
//
// Chain: tab capture -> highpass -> presence -> compressor (voice enhance)
//        -> boost gain (1x..5x) -> limiter -> analyser -> speakers

const ENHANCE_PRESETS = {
  1: { hp: 80, presence: 2.0, presenceQ: 0.9, compThreshold: -22, compRatio: 2.0, compKnee: 16 },
  2: { hp: 95, presence: 3.5, presenceQ: 1.1, compThreshold: -26, compRatio: 3.0, compKnee: 12 },
  3: { hp: 115, presence: 5.0, presenceQ: 1.3, compThreshold: -30, compRatio: 4.0, compKnee: 8 }
};

const state = { active: false, tabId: null, gain: 1, enhance: 0, rms: 0, peak: 0 };

let ctx = null;
let stream = null;
let nodes = null;
let meterTimer = null;
let trackEndedHandler = null;

function buildGraph(mediaStream, gain, enhance) {
  const audioContext = new AudioContext({ latencyHint: 'interactive' });
  const source = audioContext.createMediaStreamSource(mediaStream);

  const highpass = audioContext.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.Q.value = 0.7;

  const presence = audioContext.createBiquadFilter();
  presence.type = 'peaking';

  const compressor = audioContext.createDynamicsCompressor();

  const boost = audioContext.createGain();
  boost.gain.value = 1;

  // Limiter: hard knee, fast attack, high ratio. Keeps the boosted signal
  // from clipping the output even at 500%.
  const limiter = audioContext.createDynamicsCompressor();
  limiter.threshold.value = -1.5;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.15;

  const analyser = audioContext.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.6;

  source.connect(highpass);
  highpass.connect(presence);
  presence.connect(compressor);
  compressor.connect(boost);
  boost.connect(limiter);
  limiter.connect(analyser);
  analyser.connect(audioContext.destination);

  const graph = { source, highpass, presence, compressor, boost, limiter, analyser };
  applyEnhance(graph, enhance);
  applyGain(graph, gain);
  return { audioContext, graph };
}

function applyGain(graph, gain) {
  if (!graph || !graph.boost) return;
  const value = Math.min(5, Math.max(1, Number(gain) || 1));
  const now = graph.boost.context.currentTime;
  graph.boost.gain.cancelScheduledValues(now);
  graph.boost.gain.setTargetAtTime(value, now, 0.02);
}

function applyEnhance(graph, level) {
  if (!graph) return;
  const preset = ENHANCE_PRESETS[level] || null;
  const now = graph.highpass.context.currentTime;
  if (!preset) {
    graph.highpass.frequency.setTargetAtTime(10, now, 0.05);
    graph.presence.gain.setTargetAtTime(0, now, 0.05);
    graph.compressor.threshold.setTargetAtTime(0, now, 0.05);
    graph.compressor.ratio.setTargetAtTime(1, now, 0.05);
    graph.compressor.knee.setTargetAtTime(0, now, 0.05);
    return;
  }
  graph.highpass.frequency.setTargetAtTime(preset.hp, now, 0.05);
  graph.presence.frequency.setTargetAtTime(2800, now, 0.05);
  graph.presence.Q.setTargetAtTime(preset.presenceQ, now, 0.05);
  graph.presence.gain.setTargetAtTime(preset.presence, now, 0.05);
  graph.compressor.threshold.setTargetAtTime(preset.compThreshold, now, 0.05);
  graph.compressor.ratio.setTargetAtTime(preset.compRatio, now, 0.05);
  graph.compressor.knee.setTargetAtTime(preset.compKnee, now, 0.05);
  graph.compressor.attack.setTargetAtTime(0.006, now, 0.05);
  graph.compressor.release.setTargetAtTime(0.22, now, 0.05);
}

function startMeter() {
  stopMeter();
  const buffer = new Float32Array(nodes.analyser.fftSize);
  let lastPost = 0;
  meterTimer = setInterval(() => {
    if (!nodes || !nodes.analyser) return;
    nodes.analyser.getFloatTimeDomainData(buffer);
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < buffer.length; i += 1) {
      const sample = buffer[i];
      sum += sample * sample;
      const abs = Math.abs(sample);
      if (abs > peak) peak = abs;
    }
    state.rms = Math.sqrt(sum / buffer.length);
    state.peak = peak;
    const now = Date.now();
    if (now - lastPost > 120) {
      lastPost = now;
      chrome.runtime
        .sendMessage({ target: 'background', type: 'nd:level', tabId: state.tabId, rms: state.rms, peak: state.peak })
        .catch(() => {});
    }
  }, 100);
}

function stopMeter() {
  if (meterTimer) clearInterval(meterTimer);
  meterTimer = null;
}

async function stop() {
  stopMeter();
  if (stream) {
    if (trackEndedHandler) {
      stream.getAudioTracks().forEach((track) => track.removeEventListener('ended', trackEndedHandler));
    }
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch (_) {}
    });
  }
  if (nodes && nodes.source) {
    try {
      nodes.source.disconnect();
    } catch (_) {}
  }
  if (ctx) {
    try {
      await ctx.close();
    } catch (_) {}
  }
  stream = null;
  nodes = null;
  ctx = null;
  trackEndedHandler = null;
  state.active = false;
  state.tabId = null;
  state.rms = 0;
  state.peak = 0;
  return { ok: true, state: Object.assign({}, state) };
}

async function start(options) {
  await stop();
  const { streamId, tabId, gain, enhance } = options || {};
  if (!streamId) return { ok: false, error: 'NO_STREAM_ID', code: 'CAPTURE_FAILED' };

  let mediaStream;
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } },
      video: false
    });
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err), code: 'CAPTURE_FAILED' };
  }

  const tracks = mediaStream.getAudioTracks();
  if (!tracks.length) {
    mediaStream.getTracks().forEach((track) => track.stop());
    return { ok: false, error: 'This page has no audio to capture.', code: 'NO_AUDIO' };
  }

  const built = buildGraph(mediaStream, gain, enhance);
  ctx = built.audioContext;
  nodes = built.graph;
  stream = mediaStream;
  state.active = true;
  state.tabId = tabId;
  state.gain = Math.min(5, Math.max(1, Number(gain) || 1));
  state.enhance = Math.min(3, Math.max(0, Math.round(Number(enhance) || 0)));

  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch (_) {}
  }

  trackEndedHandler = () => {
    chrome.runtime.sendMessage({ target: 'background', type: 'nd:ended', tabId: state.tabId }).catch(() => {});
    state.active = false;
  };
  tracks[0].addEventListener('ended', trackEndedHandler);

  startMeter();
  return { ok: true, state: Object.assign({}, state) };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target !== 'offscreen') return false;

  (async () => {
    switch (msg.type) {
      case 'start':
        sendResponse(await start(msg));
        break;
      case 'stop':
        sendResponse(await stop());
        break;
      case 'status':
        sendResponse({
          ok: true,
          state: Object.assign({}, state, {
            appliedGain: nodes ? nodes.boost.gain.value : null,
            ctxState: ctx ? ctx.state : 'none',
            hp: nodes ? nodes.highpass.frequency.value : null,
            presenceDb: nodes ? nodes.presence.gain.value : null,
            compRatio: nodes ? nodes.compressor.ratio.value : null
          })
        });
        break;
      case 'set-gain':
        state.gain = Math.min(5, Math.max(1, Number(msg.gain) || 1));
        applyGain(nodes, state.gain);
        sendResponse({ ok: true, gain: state.gain });
        break;
      case 'set-enhance':
        state.enhance = Math.min(3, Math.max(0, Math.round(Number(msg.enhance) || 0)));
        applyEnhance(nodes, state.enhance);
        sendResponse({ ok: true, enhance: state.enhance });
        break;
      default:
        sendResponse({ ok: false, error: 'UNKNOWN' });
    }
  })();

  return true;
});
