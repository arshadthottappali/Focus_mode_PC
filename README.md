# Focus Mode — Free, Open-Source Chrome Extension for Deep Focus

[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Install%20Focus%20Mode-2f6853?style=for-the-badge&logo=googlechrome&logoColor=white)](https://chrome.google.com/webstore/detail/inbkpfijjhgphphmgochpgaelghlkafg)

> **Install in 1 click:** [Focus Mode on the Chrome Web Store](https://chrome.google.com/webstore/detail/inbkpfijjhgphphmgochpgaelghlkafg)

**Focus Mode** is a free, open-source, privacy-first **Chrome extension (Manifest V3)** inspired by **Lock Me Out** and **Digital Detox**. Between **9 AM and 5 PM on weekdays** (or any custom schedule/Detox timer), it surgically hides the **YouTube Home feed**, **YouTube Shorts**, and the **Instagram feed** (plus Reels & Explore) and replaces them with **custom offline calm artwork** and a **live countdown showing how long until you're free**.

Unlike blunt website blockers, Focus Mode lets you keep using YouTube Search for work tutorials and Instagram DMs while eliminating algorithmic feeds — or switch to full-site blocking, **Allowlist Mode**, **daily usage limits**, and **Strict Mode** when you need zero loopholes.

---

## Who Is Focus Mode For?

- **Remote workers & developers** who want a weekday 9–5 YouTube Home / Shorts / Instagram feed blocker without blocking YouTube tutorials.
- **Students & exam prep** looking for a free desktop Chrome alternative to Android's **Lock Me Out** or **Digital Detox**.
- **Anyone doing a dopamine detox** who needs Strict Mode (PIN, typing challenge + cooldown, or Unbreakable timer) so they can't impulsively toggle the blocker off.
- **Privacy-conscious users** who want 100% local, zero-telemetry browsing stats and zero ads.

---

## Features

- **Weekday 9–5 Focus + One-Click Presets:** Hides YouTube Home, YouTube Shorts, and Instagram Feed automatically Monday–Friday, 09:00–17:00, with quick presets for **Workday 9–5**, **Deep Morning 8–12**, and **Sleep Guard 22–07** (overnight spans supported).
- **Custom Calm Artwork + Upload Your Own + Live Countdown:** Bundled offline with 4 original serene illustrations (*Misty Mountain Lake*, *Morning Zen Garden*, *Sunlit Pine Forest*, *Rainy Hillside Window*), support for **uploading up to 6 of your own calm photos** (auto-compressed & stored locally), a **View art** toggle to hide the timer card, and a live `You're free in Xh Ym Zs` countdown.
- **Zero-Scroll Toolbar Popup & 1-Click Site Blocking:** Start an instant **Quick Detox Session** (`25m`, `1h`, `2h`, `4h`, or custom), block the website you're currently on with **1 click (`+ Block <site>`)**, or manage blocked websites right from the first tab (**Schedules & Blocking**).
- **Blocklist & Allowlist Modes:** Block custom domains/paths (e.g., `reddit.com`, `facebook.com`, `x.com`, `tiktok.com`) or enable Allowlist Mode to block the entire web except essential work sites.
- **Usage-Based Lockouts:** Set daily time (minutes) or visit limits per domain with 80% warning notifications and automatic lockout until midnight.
- **Strict Mode ON by Default (Anti-Bypass Protection):** Locks the toolbar Off switch (🔒) and rejects lenient edits during active lockouts while still allowing stricter edits. Choose between:
  - **Typing Challenge + Cooldown** (cryptographically random string, paste disabled)
  - **PIN Protection** (6+ characters, salted PBKDF2-SHA256, 5-attempt rate limit)
  - **Unbreakable** (no early exit until the timer finishes)
- **Built-in Breaks with Instant Re-Lock:** Configurable capped **Emergency Breaks** and optional **Periodic Breaks** (e.g., 5 min break every 55 min) that automatically pause media and snap back to the calm Focus screen the exact second the break ends.
- **Automatic Calm Dark Mode & Private Local Stats:** Adapts automatically to Chrome/OS dark mode, with a live 7-day browsing chart and daily domain breakdown stored only in `chrome.storage.local`.

---

## How Focus Mode Compares to Lock Me Out & Digital Detox

| Feature | Focus Mode (Chrome) | Lock Me Out (Android) | Digital Detox (Android) |
| :--- | :---: | :---: | :---: |
| Platform | Desktop Chrome (MV3) | Android | Android |
| Price | **100% Free & Open Source** | Freemium | Free (paid early quit) |
| Surgical Feed Hiding (YT Home, Shorts, IG Feed) | Yes | No (whole app/site) | No (whole app) |
| Calm Artwork + Live Countdown Overlay | Yes (4 offline artworks) | No | No |
| Recurring & Overnight Schedules | Yes | Yes | Yes |
| On-Demand Timed Detox | Yes | Yes | Yes |
| Daily Usage Limits (Time & Opens) | Yes | Yes | No |
| Blocklist & Allowlist Modes | Yes | Yes | Whitelist |
| Strict Mode (Stricter Edits Only) | Yes (Challenge / PIN / Unbreakable) | Yes (Premium) | Yes |
| Built-in Emergency & Periodic Breaks | Yes | Yes | Emergency only |
| Local-Only Privacy (Zero Servers) | Yes | Yes | Yes |

---

## How to Install in Chrome

### Option 1: Chrome Web Store (Recommended — 1 Click)

Install directly from the **[Chrome Web Store](https://chrome.google.com/webstore/detail/inbkpfijjhgphphmgochpgaelghlkafg)**, then pin **Focus Mode** to your toolbar and (recommended) enable **Allow in Incognito** under `chrome://extensions` → **Details**.

### Option 2: Manual / Developer Install (From GitHub ZIP)

1. Click the green **Code** button near the top of this GitHub page, then click **Download ZIP**.
2. Find the downloaded `.zip` file on your computer and **unzip / extract** it (right-click → **Extract All…** on Windows, or double-click on Mac).
   - *Tip:* Move the unzipped folder somewhere safe (like `Documents/Focus_mode_PC`) so you don't accidentally delete it later.
3. Open Google Chrome, type `chrome://extensions` into the address bar, and press **Enter**.
4. Turn on **Developer mode** using the toggle in the top-right corner.
5. Click **Load unpacked** (top-left) and select the unzipped folder (the one containing `manifest.json`).
6. *(Recommended)* Click the puzzle-piece icon in Chrome's toolbar to **pin Focus Mode**, then click **Details** on the Focus Mode card in `chrome://extensions` and turn on **Allow in Incognito** so Incognito tabs are also protected.

### Option 3: Using Git

```bash
git clone https://github.com/arshadthottappali/Focus_mode_PC.git
```

Then follow steps 3–6 above and select the cloned `Focus_mode_PC` folder.

---

## Frequently Asked Questions (FAQ)

**Is there a free Chrome extension like Lock Me Out or Digital Detox?**
Yes — Focus Mode brings Lock Me Out's recurring schedules, usage-based daily lockouts, blocklist/allowlist modes, built-in breaks, and Strict Mode together with Digital Detox's one-click timed lock-in sessions for desktop Chrome, completely free and open source.

**Can I hide YouTube Shorts and the YouTube Home feed during work hours without blocking YouTube Search?**
Yes. By default during your 9–5 weekday schedule, Focus Mode hides only the YouTube Home feed and Shorts (shelves, sidebar tab, and `/shorts/` pages) while leaving YouTube Search and direct video links working. You can also toggle *Block All of YouTube* if you prefer a full block.

**Does Focus Mode collect or send my browsing history anywhere?**
No. Focus Mode makes zero external network requests. All settings, schedules, PBKDF2 PIN hashes, and usage statistics stay strictly inside Chrome's local storage (`chrome.storage.local`). See [PRIVACY.md](PRIVACY.md).

**Can I prevent myself from turning Focus Mode off during work?**
Yes. Enable **Strict Mode** in the dashboard. Once a schedule or Detox is active, the toolbar Off switch is locked and lenient edits are rejected. You can require a 6+ character PIN, a typing challenge + cooldown, or make it Unbreakable until the timer finishes.

---

## Make Focus Mode Unremovable (Optional Anti-Tamper Setup)

Chrome does not allow any extension to block its own removal at `chrome://extensions`. If you want **true Lock Me Out / Cold Turkey-level tamper resistance** (so the **Remove** and **Disable** buttons are greyed out in Chrome), you can force-install Focus Mode (`inbkpfijjhgphphmgochpgaelghlkafg`) via Chrome's official Managed Policy:

* **Windows (PowerShell as Administrator):**
  ```powershell
  New-Item -Path "HKLM:\SOFTWARE\Policies\Google\Chrome\ExtensionInstallForcelist" -Force | Out-Null
  New-ItemProperty -Path "HKLM:\SOFTWARE\Policies\Google\Chrome\ExtensionInstallForcelist" -Name "1" -Value "inbkpfijjhgphphmgochpgaelghlkafg;https://clients2.google.com/service/update2/crx" -PropertyType String -Force
  ```
* **Linux (`/etc/opt/chrome/policies/managed/focus-mode.json`):**
  ```json
  {
    "ExtensionInstallForcelist": [
      "inbkpfijjhgphphmgochpgaelghlkafg;https://clients2.google.com/service/update2/crx"
    ]
  }
  ```
* **macOS:** Add `ExtensionInstallForcelist` with `inbkpfijjhgphphmgochpgaelghlkafg;https://clients2.google.com/service/update2/crx` to `/Library/Managed Preferences/com.google.Chrome.plist` (or via a `.mobileconfig` profile).

Restart Chrome after applying the policy — Focus Mode's Disable and Remove toggles will be locked. To undo it later, delete the policy entry and restart Chrome.

---

## Development, Testing & Packaging

Run the full functional and security test suite:

```bash
node --test tests/engine.test.mjs tests/security.test.mjs
```

Build a clean Chrome Web Store release `.zip` (runs tests first):

```bash
./scripts/pack-extension.sh
```

See [STORE_LISTING.md](STORE_LISTING.md) for Chrome Web Store listing copy and permission justifications.

---

## Support

Focus Mode is free and open source. If it helps you reclaim your focus, you can optionally support development here:

☕ [buymeacoffee.com/arshadtp](https://buymeacoffee.com/arshadtp)
