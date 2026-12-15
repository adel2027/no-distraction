# No Distraction - Audio (Personal build)

Personal Chromium/Brave build. Not for any store, not a replacement for the published
No Distraction 1.4.2 listing.

## What it does
- **Focus (same as the published extension):** video only, hide scrollbars, black background, video corner radius.
- **Audio boost 100-500% in 25% steps:** captured from this tab with `chrome.tabCapture`, processed in an
  offscreen document (gain node + limiter), so it works on any site whose audio plays in the tab
  (YouTube, course portals, Netflix, HTML5 players, even media in nested frames).
- **Voice enhance (separate control):** high-pass, presence lift, compressor, three strengths.
  Runs in the same graph but is independent of the boost slider.
- **Panel:** in-page overlay with shadow DOM, navy/mint design, Alt+D or the toolbar icon.

## Install (Brave, Windows or macOS)
1. Unzip `No-Distraction-Audio-Personal-1.5.1.zip` to a folder you will keep (for example
   `Documents\NoDistractionPersonal`). Do not delete the folder afterwards.
2. Open `brave://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the unzipped folder (the one that contains `manifest.json`).
5. The icon appears in the toolbar. Open any page with sound, click the icon (or press Alt+D),
   then **Start boosting**.
6. First time on a site, Brave may ask for permission to capture the tab - allow it.

## Notes and limits
- Chromium only (tabCapture does not exist in Firefox/Safari).
- Starting a boost needs a click on the panel (Chrome policy for tab capture).
- Leaving the page, reloading, or closing the tab stops the boost; the panel re-arms it on reload.
- Boost above 300% shows an amber warning: quiet recordings get loud fast, and the limiter protects
  the output but cannot restore detail that was never recorded.
- No network calls, no analytics, nothing leaves the machine.

## Files
- `manifest.json` - MV3 manifest
- `background.js` - service worker: capture stream ids, offscreen lifecycle, settings
- `offscreen.html` / `offscreen.js` - Web Audio chain
- `content.js` - overlay panel + focus mode
- `icons/` - generated icons

## 1.5.1 changes
- Fixed: every panel button was ignored by the background script (message routing bug), so Start boosting and voice enhance did nothing.
- Added a diagnostic line in the panel: capture state, applied gain, enhance level, output level, exact error text.
- Voice enhance levels can be clicked directly (they turn enhance on).
- Removed the duplicate Alt+D handler that could open and close the panel at once.
- If Brave says the extension was not invoked: click the toolbar icon on that tab first, then Start boosting.
