globalThis.bindNoDistractionControls = (root, themeRoot, api, signal) => {
  const video = root.querySelector("#video");
  const radius = root.querySelector("#video-radius");
  const radiusValue = root.querySelector("#radius-value");
  const scrollbars = root.querySelector("#scrollbars");
  const theme = root.querySelector("#theme");
  const status = root.querySelector("#status");
  const options = { signal };

  function showTheme(black) {
    themeRoot.dataset.theme = black ? "black" : "navy";
    theme.setAttribute("aria-pressed", String(black));
    theme.title = black ? "Switch to navy theme" : "Switch to black theme";
  }

  function showRadius(value) {
    radius.value = Number.isInteger(value) ? value : radius.defaultValue;
    radiusValue.value = `${radius.value} px`;
    radius.setAttribute("aria-valuetext", `${radius.value} pixels`);
  }

  radius.addEventListener("input", () => {
    const value = radius.valueAsNumber;
    showRadius(value);
    chrome.storage.local.set({ videoCornerRadius: value }).catch(() => {
      status.textContent = "Could not save the video corner radius.";
    });
  }, options);

  theme.addEventListener("click", async () => {
    const black = theme.getAttribute("aria-pressed") !== "true";
    showTheme(black);
    status.textContent = "";
    try {
      await chrome.storage.local.set({ popupTheme: black ? "black" : "navy" });
    } catch {
      showTheme(!black);
      status.textContent = "Could not save the theme.";
    }
  }, options);

  video.addEventListener("change", async () => {
    video.disabled = true;
    status.textContent = "";
    try {
      const { state } = await api.toggleVideo();
      video.checked = state === "on";
      if (state === "empty") status.textContent = "Open a visible video in this tab first.";
      if (state === "unavailable") status.textContent = "Video only is unavailable on this page.";
    } catch {
      video.checked = !video.checked;
      status.textContent = "Could not change video mode.";
    } finally {
      video.disabled = false;
    }
  }, options);

  scrollbars.addEventListener("change", async () => {
    const enabled = scrollbars.checked;
    scrollbars.disabled = true;
    status.textContent = "";
    try {
      const result = await api.setScrollbars(enabled);
      if (result.permissionRequired) {
        scrollbars.checked = false;
        status.textContent = "Allow website access in the settings tab.";
        return;
      }
      if (result.error) throw new Error("Setting was not applied.");
      scrollbars.checked = result.enabled;
    } catch {
      scrollbars.checked = !enabled;
      status.textContent = "Could not change the scrollbar setting.";
    } finally {
      scrollbars.disabled = false;
    }
  }, options);

  const reflectStorage = (changes, area) => {
    if (area === "local" && changes.hideScrollbars) {
      scrollbars.checked = changes.hideScrollbars.newValue === true;
    }
  };
  chrome.storage.onChanged.addListener(reflectStorage);
  signal?.addEventListener("abort", () => chrome.storage.onChanged.removeListener(reflectStorage), { once: true });

  return api.read().then(({ popupTheme, hideScrollbars, videoOn, videoAvailable, videoCornerRadius, error }) => {
    if (error) throw new Error("Settings unavailable.");
    showTheme(popupTheme === "black");
    video.checked = videoOn;
    video.disabled = !videoAvailable;
    scrollbars.checked = hideScrollbars === true;
    scrollbars.disabled = false;
    theme.disabled = false;
    showRadius(videoCornerRadius);
    radius.disabled = false;
  }).catch(() => { status.textContent = "Could not load the settings."; });
};

// Firefox: executeScript returns the last expression value, and a function is not cloneable.
undefined;
