const siteAccess = { origins: chrome.runtime.getManifest().optional_host_permissions };

bindNoDistractionControls(document, document.documentElement, {
  read: async () => ({
    ...await chrome.storage.local.get(["popupTheme", "hideScrollbars", "videoCornerRadius"]),
    videoOn: false,
    videoAvailable: false,
  }),
  setScrollbars: async enabled => {
    if (enabled && !await chrome.permissions.request(siteAccess)) return { enabled: false };
    return chrome.runtime.sendMessage({ type: "scrollbars:set", enabled });
  },
});
