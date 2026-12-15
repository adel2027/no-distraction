(() => {
  if (globalThis.closeVideoOnly) {
    globalThis.closeVideoOnly();
    return "off";
  }

  const hasVisibleVideo = [...document.querySelectorAll("video")].some(video => {
    if (!video.currentSrc && !video.srcObject && !video.poster) return false;
    const { left, right, top, bottom, width, height } = video.getBoundingClientRect();
    return width >= 64 && height >= 48 && right > 0 && bottom > 0
      && left < innerWidth && top < innerHeight
      && getComputedStyle(video).visibility === "visible";
  });
  if (!hasVisibleVideo) return "empty";

  const root = document.documentElement;
  const style = new CSSStyleSheet();
  const events = new AbortController();
  const roundedVideos = new Map();
  const frame = document.createElement("canvas");
  const sampleWidth = 160;
  const sampleHeight = 96;
  const videoProperties = ["object-fit", "object-position", "clip-path"];
  const defaultRadius = 24;
  let radius = defaultRadius;
  let receivedRadiusChange = false;

  function updateRadius(value) {
    const nextRadius = Number.isInteger(value) ? Math.max(0, Math.min(48, value)) : defaultRadius;
    if (nextRadius === radius) return;
    radius = nextRadius;
    for (const video of roundedVideos.keys()) updateVideoClip(video);
  }

  function onRadiusChange(changes, area) {
    if (area !== "local" || !changes.videoCornerRadius) return;
    receivedRadiusChange = true;
    updateRadius(changes.videoCornerRadius.newValue);
  }

  function matchesDeclaration(video, name, declaration) {
    return declaration && video.style.getPropertyValue(name) === declaration.parsed
      && video.style.getPropertyPriority(name) === "important";
  }

  function updateVideoClip(video) {
    const { matte, applied } = roundedVideos.get(video);
    const { clientWidth: width, clientHeight: height, videoWidth, videoHeight } = video;
    const ratio = videoWidth && videoHeight ? Math.min(width / videoWidth, height / videoHeight) : 0;
    const imageWidth = ratio ? videoWidth * ratio : width;
    const imageHeight = ratio ? videoHeight * ratio : height;
    const x = (width - imageWidth) / 2 + imageWidth * matte.x;
    const y = (height - imageHeight) / 2 + imageHeight * matte.y;
    const clip = `inset(${y.toFixed(2)}px ${x.toFixed(2)}px round ${radius}px)`;
    const values = ["contain", "center center", clip];
    for (const [index, name] of videoProperties.entries()) {
      const declaration = applied.get(name);
      if (declaration?.input !== values[index] || !matchesDeclaration(video, name, declaration)) {
        video.style.setProperty(name, values[index], "important");
        applied.set(name, { input: values[index], parsed: video.style.getPropertyValue(name) });
      }
    }
  }

  function readMatte(video) {
    // Reset the canvas so a cross-origin video cannot affect the next player.
    frame.width = sampleWidth;
    frame.height = sampleHeight;
    const ctx = frame.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(video, 0, 0, sampleWidth, sampleHeight);
    const { data } = ctx.getImageData(0, 0, sampleWidth, sampleHeight);

    function blackLine(axis, line) {
      const length = axis === "x" ? sampleHeight : sampleWidth;
      let dark = 0;
      for (let point = 0; point < length; point++) {
        const offset = 4 * (axis === "x" ? point * sampleWidth + line : line * sampleWidth + point);
        if (Math.max(data[offset], data[offset + 1], data[offset + 2]) <= 16) dark++;
      }
      return dark >= length * 0.98;
    }

    function pairedInset(axis, length) {
      const max = Math.floor(length * 0.24);
      let start = 0;
      let end = 0;
      while (start <= max && blackLine(axis, start)) start++;
      while (end <= max && blackLine(axis, length - end - 1)) end++;
      // Only remove matching, solid black bars with a clear image edge on both sides.
      if (start < 2 || end < 2 || start > max || end > max || Math.abs(start - end) > 1) return 0;
      if (blackLine(axis, start + 1) || blackLine(axis, length - end - 2)) return 0;
      return Math.min(start, end) / length;
    }

    return { x: pairedInset("x", sampleWidth), y: pairedInset("y", sampleHeight) };
  }

  function checkMatte(video) {
    const state = roundedVideos.get(video);
    if (state.checked || state.timer !== undefined || video.readyState < 2) return;
    const rect = video.getBoundingClientRect();
    if (rect.width < 64 || rect.height < 48 || rect.right <= 0 || rect.bottom <= 0
      || rect.left >= innerWidth || rect.top >= innerHeight) return;
    try {
      const matte = readMatte(video);
      if (!matte.x && !matte.y) {
        state.checked = true;
        return;
      }
      if (state.candidate?.x === matte.x && state.candidate?.y === matte.y) {
        state.matte = matte;
        state.checked = true;
        updateVideoClip(video);
      } else if (state.candidate) {
        state.checked = true;
      } else {
        state.candidate = matte;
        state.timer = setTimeout(() => {
          state.timer = undefined;
          if (roundedVideos.get(video) === state) checkMatte(video);
        }, 180);
      }
    } catch {
      // Restricted media still gets the normal rounded video clip.
      state.checked = true;
    }
  }

  const sizeObserver = new ResizeObserver(entries => {
    for (const { target } of entries) {
      if (roundedVideos.has(target)) updateVideoClip(target);
    }
  });
  const visibilityObserver = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting && roundedVideos.has(target)) checkMatte(target);
    }
  });
  const videoStyleObserver = new MutationObserver(changes => {
    for (const video of new Set(changes.map(change => change.target))) {
      const state = roundedVideos.get(video);
      if (state && videoProperties.some(name => !matchesDeclaration(video, name, state.applied.get(name)))) {
        updateVideoClip(video);
      }
    }
  });

  function forgetVideo(video) {
    const state = roundedVideos.get(video);
    clearTimeout(state.timer);
    roundedVideos.delete(video);
    for (const [property, value, priority] of state.previous) {
      if (value) video.style.setProperty(property, value, priority);
      else video.style.removeProperty(property);
    }
    sizeObserver.unobserve(video);
    visibilityObserver.unobserve(video);
  }

  function trackVideos() {
    videoStyleObserver.disconnect();
    for (const video of roundedVideos.keys()) {
      if (!root.contains(video)) forgetVideo(video);
    }
    for (const video of root.querySelectorAll("video")) {
      if (!roundedVideos.has(video)) {
        roundedVideos.set(video, {
          matte: { x: 0, y: 0 },
          applied: new Map(),
          previous: videoProperties.map(property =>
            [property, video.style.getPropertyValue(property), video.style.getPropertyPriority(property)]),
        });
        sizeObserver.observe(video);
        visibilityObserver.observe(video);
        updateVideoClip(video);
      }
      videoStyleObserver.observe(video, { attributes: true, attributeFilter: ["style"] });
    }
  }

  const treeObserver = new MutationObserver(changes => {
    if (changes.some(change => [...change.addedNodes, ...change.removedNodes].some(node =>
      node.nodeType === Node.ELEMENT_NODE && (node.matches("video") || node.querySelector("video"))
    ))) trackVideos();
  });
  style.replaceSync(`
    :root[data-video-only-active],
    :root[data-video-only-active] body {
      background: #000 !important;
      color: transparent !important;
    }

    /* Opacity leaves the site's scroll containers and input targets in place. */
    :root[data-video-only-active] body :not(video, :has(video), no-distraction-panel) {
      opacity: 0 !important;
    }

    :root[data-video-only-active] body :has(video) {
      background: transparent !important;
      border-color: transparent !important;
      box-shadow: none !important;
      color: transparent !important;
      outline-color: transparent !important;
      text-shadow: none !important;
    }

    :root[data-video-only-active]::before,
    :root[data-video-only-active]::after,
    :root[data-video-only-active] body::before,
    :root[data-video-only-active] body::after,
    :root[data-video-only-active] body *::before,
    :root[data-video-only-active] body *::after,
    :root[data-video-only-active] body *::backdrop {
      opacity: 0 !important;
    }

    :root[data-video-only-active],
    :root[data-video-only-active] body,
    :root[data-video-only-active] body * {
      scrollbar-color: transparent transparent !important;
    }

    :root[data-video-only-active]::-webkit-scrollbar,
    :root[data-video-only-active]::-webkit-scrollbar-thumb,
    :root[data-video-only-active]::-webkit-scrollbar-track,
    :root[data-video-only-active]::-webkit-scrollbar-button,
    :root[data-video-only-active] body *::-webkit-scrollbar,
    :root[data-video-only-active] body *::-webkit-scrollbar-thumb,
    :root[data-video-only-active] body *::-webkit-scrollbar-track,
    :root[data-video-only-active] body *::-webkit-scrollbar-button {
      background: transparent !important;
      border-color: transparent !important;
      box-shadow: none !important;
    }

    :root[data-video-only-active] body video {
      background: #000 !important;
    }

    :root[data-video-only-active] body video::-webkit-media-controls {
      display: none !important;
    }
  `);

  function close(notify = false) {
    events.abort();
    chrome.storage.onChanged.removeListener(onRadiusChange);
    treeObserver.disconnect();
    videoStyleObserver.disconnect();
    for (const video of roundedVideos.keys()) forgetVideo(video);
    sizeObserver.disconnect();
    visibilityObserver.disconnect();
    root.removeAttribute("data-video-only-active");
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(sheet => sheet !== style);
    delete globalThis.closeVideoOnly;
    if (notify) chrome.runtime.sendMessage("video-only:off").catch(() => {});
  }

  document.adoptedStyleSheets = [...document.adoptedStyleSheets, style];
  root.setAttribute("data-video-only-active", "");
  chrome.storage.onChanged.addListener(onRadiusChange);
  chrome.storage.local.get("videoCornerRadius").then(settings => {
    if (!events.signal.aborted && !receivedRadiusChange) updateRadius(settings.videoCornerRadius);
  }).catch(() => {});
  trackVideos();
  treeObserver.observe(root, { childList: true, subtree: true });
  document.addEventListener("resize", event => {
    if (roundedVideos.has(event.target)) updateVideoClip(event.target);
  }, { capture: true, signal: events.signal });
  document.addEventListener("loadeddata", event => {
    if (roundedVideos.has(event.target)) checkMatte(event.target);
  }, { capture: true, signal: events.signal });
  document.addEventListener("loadstart", event => {
    const state = roundedVideos.get(event.target);
    if (!state) return;
    clearTimeout(state.timer);
    state.timer = state.candidate = undefined;
    state.checked = false;
    state.matte = { x: 0, y: 0 };
    updateVideoClip(event.target);
  }, { capture: true, signal: events.signal });
  for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "auxclick", "contextmenu", "touchstart", "touchend"]) {
    window.addEventListener(type, event => {
      const path = event.composedPath();
      if (path.includes(globalThis.noDistractionPanel)) return;
      if (type === "click" && event.button === 0 && event.isTrusted) {
        const candidates = [...roundedVideos.entries()].filter(([video, state]) => {
          const rect = video.getBoundingClientRect();
          const { videoWidth, videoHeight, clientWidth, clientHeight } = video;
          if (!rect.width || !rect.height || !clientWidth || !clientHeight || !videoWidth || !videoHeight) return false;
          const scale = Math.min(clientWidth / videoWidth, clientHeight / videoHeight);
          const x = ((clientWidth - videoWidth * scale) / 2 + videoWidth * scale * state.matte.x) * rect.width / clientWidth;
          const y = ((clientHeight - videoHeight * scale) / 2 + videoHeight * scale * state.matte.y) * rect.height / clientHeight;
          const computed = getComputedStyle(video);
          return computed.visibility === "visible" && computed.display !== "none"
            && event.clientX >= rect.left + x && event.clientX < rect.right - x
            && event.clientY >= rect.top + y && event.clientY < rect.bottom - y;
        });
        const candidate = candidates.find(([video]) => !video.paused && !video.ended) ?? candidates[0];
        if (candidate) {
          const video = candidate[0];
          if (video.paused || video.ended) video.play().catch(() => {});
          else video.pause();
        }
      }
      event.preventDefault();
      event.stopImmediatePropagation();
    }, { capture: true, passive: false, signal: events.signal });
  }
  window.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.altKey || event.ctrlKey || event.metaKey) return;
    if (globalThis.noDistractionPanel?.matches(":popover-open")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    close(true);
  }, { capture: true, signal: events.signal });
  window.addEventListener("pagehide", () => close(), { signal: events.signal });
  globalThis.closeVideoOnly = close;
  return "on";
})();
