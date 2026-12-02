# Focus Mode — Chrome Extension

A Manifest V3 Chrome extension inspired by **Lock Me Out** and **Digital Detox** that hides distracting feeds and locks out websites on a schedule, usage budget, or timed Detox — replacing them with custom calm artwork and a live countdown until you're free.

## Features

- **Weekday 9–5 Focus (Default Schedule):** Automatically hides the **YouTube Home feed**, **YouTube Shorts**, and **Instagram Feed** (plus Reels/Explore) while keeping YouTube search and Instagram DMs usable.
- **Custom Calm Pictures + Live Countdown:** Ships with 4 original offline calm artworks (`Misty Mountain Lake`, `Morning Zen Garden`, `Sunlit Pine Forest`, `Rainy Hillside Window`) and a live `You're free in Xh Ym Zs` countdown.
- **Toolbar On/Off Switch & Quick Detox:** Toggle Focus Mode from the Chrome toolbar or launch an instant Detox session (`25m`, `1h`, `2h`, `4h`, or custom duration).
- **Multiple Schedules & Overnight Support:** Create unlimited recurring schedules (including overnight spans like `22:00–07:00`).
- **Blocklist & Allowlist Modes:** Block specific domains/paths or switch to Allowlist Mode to block everything except essential work sites.
- **Usage-Based Lockouts:** Set daily time (minutes) or visit limits per domain with 80% warning notifications and automatic lockout until midnight.
- **Strict Mode (Circumvention Protection):** Locks the toolbar Off switch and rejects lenient edits during active lockouts while still allowing stricter edits. Choose between **Typing Challenge + Cooldown**, **PIN Protection**, or **Unbreakable**.
- **Built-in Breaks:** Configurable capped Emergency Breaks and optional Periodic Breaks (e.g., 5 min every 55 min).
- **Local Usage Stats Dashboard:** Private 7-day browsing chart and daily domain breakdown stored only in `chrome.storage.local`.

## How to Install in Chrome

### Option 1: Easy Way (No Coding Required)

1. Click the green **Code** button near the top of this GitHub page, then click **Download ZIP**.
2. Find the downloaded `.zip` file on your computer and **unzip / extract** it (right-click → **Extract All…** on Windows, or double-click on Mac).
   - *Tip:* Move the unzipped folder somewhere safe (like `Documents/Focus_mode_PC`) so you don't accidentally delete it later.
3. Open Google Chrome, type `chrome://extensions` into the address bar, and press **Enter**.
4. Turn on **Developer mode** using the toggle in the top-right corner.
5. Click **Load unpacked** (top-left) and select the unzipped folder (the one containing `manifest.json`).
6. *(Recommended)* Click the puzzle-piece icon in Chrome's toolbar to **pin Focus Mode**, then click **Details** on the Focus Mode card in `chrome://extensions` and turn on **Allow in Incognito** so Incognito tabs are also protected.

### Option 2: Using Git

```bash
git clone https://github.com/arshadthottappali/Focus_mode_PC.git
```

Then follow steps 3–6 above and select the cloned `Focus_mode_PC` folder.

## Running Tests

```bash
node --test tests/engine.test.mjs
```
