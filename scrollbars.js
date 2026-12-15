(() => {
  if (globalThis.noDistractionScrollbars) return;
  globalThis.noDistractionScrollbars = true;

  const style = new CSSStyleSheet();
  style.replaceSync(`
    :is(*, #no-distraction-scrollbars) { scrollbar-width: none !important; }
    :is(*, #no-distraction-scrollbars)::-webkit-scrollbar { display: none !important; }
  `);

  function apply(enabled) {
    const sheets = document.adoptedStyleSheets;
    const applied = sheets.includes(style);
    if (enabled === applied) return;
    document.adoptedStyleSheets = enabled ? [...sheets, style] : sheets.filter(sheet => sheet !== style);
  }

  let receivedChange = false;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.hideScrollbars) {
      receivedChange = true;
      apply(changes.hideScrollbars.newValue === true);
    }
  });
  chrome.storage.local.get("hideScrollbars").then(({ hideScrollbars }) => {
    if (!receivedChange) apply(hideScrollbars === true);
  }).catch(() => {});
})();
