const busyTabs = new Set();
const titles = {
  on: "No Distraction · إيقاف",
  off: "No Distraction · تشغيل",
  empty: "No Distraction · افتح فيديو ظاهر في التبويب الأول",
  unavailable: "No Distraction · الوضع مش متاح في الصفحة دي",
};

let panelAssets;
async function openPanel(tabId) {
  panelAssets ??= Promise.all([
    fetch(chrome.runtime.getURL("popup.css")).then(response => response.text()),
    fetch(chrome.runtime.getURL("icon32.png")).then(async response =>
      "data:image/png;base64," + btoa(String.fromCharCode(...new Uint8Array(await response.arrayBuffer())))),
  ]).catch(error => {
    panelAssets = undefined;
    throw error;
  });
  const target = { tabId };
  const assets = await panelAssets;
  await chrome.scripting.executeScript({ target, files: ["controls.js", "in-page.js"] });
  await chrome.scripting.executeScript({
    target, args: assets, func: (css, icon) => globalThis.openNoDistractionPanel(css, icon),
  });
}

chrome.action.onClicked.addListener(({ id: tabId }) => {
  if (tabId === undefined) return;
  openPanel(tabId).catch(() => chrome.tabs.create({ url: chrome.runtime.getURL("popup.html") }))
    .catch(console.error);
});

async function showState(tabId, state) {
  await Promise.all([
    chrome.action.setBadgeBackgroundColor({ tabId, color: state === "on" ? "#047857" : "#52525b" }),
    chrome.action.setBadgeText({ tabId, text: { on: "ON", empty: "—", unavailable: "—" }[state] ?? "" }),
    chrome.action.setTitle({ tabId, title: titles[state] }),
  ]).catch(() => {});
}

async function toggleForTab({ id: tabId }) {
  if (tabId === undefined || busyTabs.has(tabId)) return "unavailable";
  busyTabs.add(tabId);
  try {
    const [page] = await chrome.scripting.executeScript({
      target: { tabId },
      files: ["toggle.js"],
    });
    const state = page?.result ?? "unavailable";
    await showState(tabId, state);
    return state;
  } catch {
    await showState(tabId, "unavailable");
    return "unavailable";
  } finally {
    busyTabs.delete(tabId);
  }
}

const scrollbarScript = {
  id: "hide-scrollbars",
  matches: chrome.runtime.getManifest().optional_host_permissions,
  js: ["scrollbars.js"],
  allFrames: true,
  matchOriginAsFallback: true,
  runAt: "document_start",
};
const siteAccess = { origins: scrollbarScript.matches };
let scrollbarUpdate = Promise.resolve();

function setScrollbarMode(enabled) {
  const update = scrollbarUpdate.then(async () => {
    const hideScrollbars = enabled && await chrome.permissions.contains(siteAccess);
    const filter = { ids: [scrollbarScript.id] };
    const registered = (await chrome.scripting.getRegisteredContentScripts(filter)).length > 0;
    const current = await chrome.storage.local.get("hideScrollbars");
    if (registered === hideScrollbars && current.hideScrollbars === hideScrollbars) return hideScrollbars;
    if (hideScrollbars && !registered) {
      await chrome.scripting.registerContentScripts([scrollbarScript]);
    } else if (!hideScrollbars && registered) {
      await chrome.scripting.unregisterContentScripts(filter);
    }
    await chrome.storage.local.set({ hideScrollbars });

    if (hideScrollbars) {
      const tabs = await chrome.tabs.query({ url: scrollbarScript.matches });
      await Promise.allSettled(tabs.map(({ id: tabId }) =>
        chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: scrollbarScript.js })
          .catch(() => chrome.scripting.executeScript({ target: { tabId }, files: scrollbarScript.js }))
      ));
    }
    return hideScrollbars;
  });
  scrollbarUpdate = update.catch(() => {});
  return update;
}

function restoreScrollbarMode() {
  chrome.storage.local.get("hideScrollbars")
    .then(({ hideScrollbars }) => setScrollbarMode(hideScrollbars === true))
    .catch(console.error);
}

chrome.runtime.onInstalled.addListener(restoreScrollbarMode);
chrome.runtime.onStartup.addListener(restoreScrollbarMode);
chrome.permissions.onAdded.addListener(({ origins }) => {
  if (origins?.some(origin => scrollbarScript.matches.includes(origin) || origin === "*://*/*" || origin === "<all_urls>")) {
    void setScrollbarMode(true).catch(console.error);
  }
});
chrome.permissions.onRemoved.addListener(() => {
  chrome.permissions.contains(siteAccess).then(granted => {
    if (!granted) return setScrollbarMode(false);
  }).catch(console.error);
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message === "video-only:off" && sender.frameId === 0 && sender.tab?.id !== undefined) {
    void showState(sender.tab.id, "off");
    return;
  }
  const settings = sender.url === chrome.runtime.getURL("popup.html");
  const tabId = sender.frameId === 0 ? sender.tab?.id : undefined;
  if (!settings && tabId === undefined) return;
  if (message?.type === "panel:read" && !settings) {
    Promise.all([
      chrome.storage.local.get(["popupTheme", "hideScrollbars", "videoCornerRadius"]),
      chrome.scripting.executeScript({ target: { tabId }, func: () => !!globalThis.closeVideoOnly }),
    ]).then(([preferences, result]) => respond({
      ...preferences, videoOn: result[0]?.result === true, videoAvailable: true,
    }), () => respond({ error: true }));
    return true;
  }
  if (message?.type === "video-only:toggle" && !settings) {
    toggleForTab({ id: tabId }).then(state => respond({ state }));
    return true;
  }
  if (message?.type === "scrollbars:set" && typeof message.enabled === "boolean") {
    (async () => {
      if (!settings && message.enabled && !await chrome.permissions.contains(siteAccess)) {
        await chrome.tabs.create({ url: chrome.runtime.getURL("popup.html") });
        return { permissionRequired: true };
      }
      return { enabled: await setScrollbarMode(message.enabled) };
    })().then(respond, () => respond({ error: true }));
    return true;
  }
});

chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === "loading") void showState(tabId, "off");
});
