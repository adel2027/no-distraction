# No Distraction

Hide page clutter and watch videos without distractions. Keep scrolling as usual.

Version 1.4.2. A Firefox add-on built on Manifest V3. The manifest targets Firefox
(it sets a Gecko add-on ID and a minimum Firefox version), so it is not a Chrome build.

## What it does

The toolbar button opens a small panel with three controls:

- **Video only**: hides page clutter in the current tab so the video stands out.
- **Hide scrollbars**: hides scrollbars on all websites. Scrolling itself keeps working.
- **Video corner radius**: a slider from 0 to 48 px, default 24 px.

The panel also has a switch between a navy and a black theme. Settings are saved with the
browser storage API.

## Permissions

- `activeTab`, `scripting`: to run the focus code in the tab you use it on.
- `storage`: to remember your settings.
- Optional host permissions for `http://*/*` and `https://*/*`, requested only when needed.

The manifest declares that no data is collected (`data_collection_permissions: none`).

## Install temporarily in Firefox

1. Download or clone this repository.
2. Open `about:debugging#/runtime/this-firefox` in Firefox 140 or newer.
3. Click **Load Temporary Add-on...** and pick `manifest.json` from this folder.

A temporary add-on is removed when Firefox restarts.

## File layout

| File | Role |
| --- | --- |
| `manifest.json` | Add-on manifest (MV3, Firefox settings) |
| `background.js` | Background script: toolbar button, tab state and badge |
| `toggle.js` | Video-only mode logic injected into the page |
| `in-page.js` | In-page panel |
| `controls.js` | Shared control bindings for the panel and the popup |
| `scrollbars.js` | Scrollbar hiding |
| `popup.html`, `popup.css`, `popup.js` | Popup page and its styles |
| `icon16.png`, `icon32.png`, `icon48.png`, `icon128.png` | Icons |
