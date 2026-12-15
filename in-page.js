globalThis.openNoDistractionPanel = (css, icon) => {
  const existing = globalThis.noDistractionPanel;
  if (existing?.isConnected) {
    existing.hidePopover();
    existing.remove();
    return;
  }

  function make(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    node.append(...children);
    return node;
  }

  function themeIcon(className, pathData) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    for (const [name, value] of Object.entries({
      class: className, width: "16", height: "16", viewBox: "0 0 24 24",
      fill: "none", stroke: "currentColor", "stroke-width": "1.8",
      "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true",
    })) svg.setAttribute(name, value);
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", pathData);
    svg.append(path);
    return svg;
  }

  function setting(id, title, description) {
    return make("label", { class: "setting" },
      make("span", {}, make("strong", {}, title), make("small", {}, description)),
      make("input", { id, type: "checkbox", role: "switch", "aria-label": title, disabled: "" }),
    );
  }

  const host = make("no-distraction-panel", { popover: "auto", role: "dialog", "aria-label": "No Distraction" });
  const shadow = host.attachShadow({ mode: "closed" });
  const style = new CSSStyleSheet();
  style.replaceSync(css + `
    :host {
      position: fixed !important;
      inset: 12px 12px auto auto !important;
      margin: 0 !important;
      padding: 0 !important;
      border: 0 !important;
      width: min(288px, calc(100vw - 24px)) !important;
      max-width: none !important;
      background: transparent !important;
      clip-path: inset(0 round 18px) !important;
      opacity: 1 !important;
      visibility: visible !important;
    }
    :host::backdrop { background: transparent; }
    .popup { max-height: min(560px, calc(100dvh - 24px)); }
  `);
  shadow.adoptedStyleSheets = [style];
  const theme = make("button", {
    id: "theme", class: "theme-toggle", type: "button", disabled: "",
    "aria-label": "Black theme", "aria-pressed": "false", title: "Switch to black theme",
  },
  themeIcon("moon", "M20.8 14.3A8.9 8.9 0 0 1 9.7 3.2 9 9 0 1 0 20.8 14.3Z"),
  themeIcon("sun", "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"));
  shadow.append(make("main", { class: "popup" },
    make("header", {}, make("img", { src: icon, alt: "", width: "26", height: "26" }), make("h1", {}, "No Distraction"), theme),
    make("div", { class: "settings" },
      setting("video", "Video only", "Hide page clutter in this tab"),
      setting("scrollbars", "Hide scrollbars", "All websites · scrolling stays on"),
      make("div", { class: "radius-setting" },
        make("div", { class: "radius-heading" },
          make("label", { for: "video-radius" }, "Video corner radius"),
          make("output", { id: "radius-value", for: "video-radius", "aria-hidden": "true" }, "24 px")),
        make("input", { id: "video-radius", type: "range", min: "0", max: "48", value: "24", disabled: "" }))),
    make("p", { id: "status", role: "status" }),
  ));

  const events = new AbortController();
  host.addEventListener("toggle", event => {
    if (event.newState !== "closed") return;
    events.abort();
    host.remove();
    if (globalThis.noDistractionPanel === host) delete globalThis.noDistractionPanel;
  });
  globalThis.noDistractionPanel = host;
  (document.fullscreenElement ?? document.documentElement).append(host);
  host.showPopover();

  const send = message => chrome.runtime.sendMessage(message);
  bindNoDistractionControls(shadow, host, {
    read: () => send({ type: "panel:read" }),
    toggleVideo: () => send({ type: "video-only:toggle" }),
    setScrollbars: enabled => send({ type: "scrollbars:set", enabled }),
  }, events.signal).then(() => {
    if (host.matches(":popover-open") && !shadow.activeElement) {
      shadow.querySelector("#video").focus({ preventScroll: true });
    }
  });
};

// Firefox: executeScript returns the last expression value, and a function is not cloneable.
undefined;
