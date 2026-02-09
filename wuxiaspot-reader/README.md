# WuxiaSpot Auto Reader

A Microsoft Edge Mobile (Android) Manifest V3 browser extension that automatically reads WuxiaSpot novel chapters aloud using text-to-speech. It continues reading even when the phone is locked/screen is off, and auto-advances to the next chapter when the current one finishes.

## Features

- Detects WuxiaSpot chapter pages and extracts clean text (no ads)
- Reads chapters aloud using the Web Speech API (TTS)
- Keeps reading when the phone is locked (silent audio keep-alive trick)
- Lock-screen media controls (play/pause/next/previous)
- Automatically navigates to the next chapter when finished
- Adjustable reading speed (0.5x to 3.0x)
- TTS voice selection
- Fallback to `chrome.tts` if offscreen documents are not supported

## Installation

### Microsoft Edge Mobile (Android)

1. Transfer the `wuxiaspot-reader/` folder to your phone (or access it via a local server)
2. Open Edge and go to `edge://extensions`
3. Enable **Developer mode**
4. Tap **Load unpacked** and select the `wuxiaspot-reader` folder
5. The extension icon should appear in the toolbar

### Kiwi Browser (Alternative)

If Edge mobile is too restrictive, [Kiwi Browser](https://kiwibrowser.com/) offers full Chromium extension support on Android:

1. Install Kiwi Browser from the Play Store
2. Go to `chrome://extensions`
3. Enable Developer mode
4. Load the unpacked extension

### Desktop Edge/Chrome (for testing)

1. Go to `edge://extensions` or `chrome://extensions`
2. Enable Developer mode
3. Click "Load unpacked" and select the `wuxiaspot-reader` folder

## One-Time Setup (Android)

These steps ensure the extension can keep reading in the background:

1. **Disable battery optimization for Edge:**
   Settings > Apps > Edge > Battery > Unrestricted

2. **Keep notifications enabled for Edge:**
   Settings > Apps > Edge > Notifications > Allow
   (Needed for Media Session / lock-screen controls)

3. **Set media volume** to your preferred level before locking the screen

## How to Use

1. Open Edge and navigate to a WuxiaSpot novel chapter
2. Tap the extension icon in the toolbar
3. Press **Play** to start reading
4. Lock your phone -- reading continues in the background
5. When the chapter ends, the extension automatically loads and reads the next chapter
6. Use lock-screen controls to pause, resume, or skip chapters

### Popup Controls

| Button | Action |
|--------|--------|
| Previous | Go to previous chapter |
| Play/Pause | Start, pause, or resume reading |
| Stop | Stop reading entirely |
| Next | Skip to next chapter |

### Settings

- **Speed slider:** Adjust TTS speed from 0.5x to 3.0x
- **Auto-advance:** Toggle automatic next-chapter navigation
- **TTS Voice:** Select from available system voices

## Troubleshooting

| Problem | Solution |
|---------|----------|
| TTS stops when screen locks | Disable battery optimization for Edge (Settings > Apps > Edge > Battery > Unrestricted) |
| No sound | Check media volume is up. Check that TTS is working (Settings > Accessibility > Text-to-speech) |
| Wrong text extracted | The site layout may have changed. Open a GitHub issue with the chapter URL |
| "Next" button not found | The chapter may be the last one, or the site structure changed. Check the chapter page for a NEXT link |
| Extension not loading on mobile | Try Kiwi Browser instead, which has better extension support |
| TTS voice sounds robotic | Try selecting a different voice in the popup dropdown. Install Google TTS from Play Store for better voices |
| Reading stops after a few chapters | Android may still be killing the process. Ensure Edge is excluded from battery optimization and Doze mode |

## Architecture

```
Content Script (per tab)
  - Detects chapter pages
  - Extracts clean text
  - Finds NEXT/PREV URLs
  - Sends data to Background

Background Service Worker
  - Orchestrates reading flow
  - Manages state
  - Handles navigation between chapters
  - Creates offscreen document

Offscreen Document
  - Plays silent audio loop (keeps process alive on lock screen)
  - Runs TTS via Web Speech API
  - Provides Media Session lock-screen controls

Popup
  - Play/Pause/Stop/Next/Prev controls
  - Speed and voice settings
  - Auto-advance toggle
```

## File Structure

```
wuxiaspot-reader/
  manifest.json      - Extension configuration (Manifest V3)
  background.js      - Service worker orchestrator
  content.js         - Page scraper (injected on WuxiaSpot)
  offscreen.html     - Hidden audio container
  offscreen.js       - TTS engine + keep-alive logic
  popup.html         - User controls UI
  popup.js           - Popup logic
  silent.mp3         - 1-second silent audio (keeps process alive)
  icons/
    icon16.png       - Toolbar icon (16x16)
    icon48.png       - Extension page icon (48x48)
    icon128.png      - Store/install icon (128x128)
```
