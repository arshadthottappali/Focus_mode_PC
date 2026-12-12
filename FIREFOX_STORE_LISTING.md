# Firefox Add-ons (AMO) Listing — Focus Mode (v1.1.2)

- **Live Mozilla Add-ons URL:** https://addons.mozilla.org/addon/focus-mode-site-blocker/
- **AMO Add-on Ref:** `Addon#3159903`
- **Gecko ID:** `focus-mode@arshadthottappali.github.io`
- **Auto-Install XPI URL (`policies.json`):** `https://addons.mozilla.org/firefox/downloads/latest/focus-mode-site-blocker/latest.xpi`

---

## Step 1: Build the Firefox ZIP on Windows (1 Click)
1. Run `git pull` on your PC.
2. Double-click **`scripts\pack-windows.bat`** in File Explorer.
3. It automatically creates:
   - `dist\focus-mode-firefox-v1.1.2.zip` *(puts `manifest.firefox.json` inside as `manifest.json` with forward-slash paths required by Mozilla)*
   - `dist\focus-mode-chrome-v1.1.2.zip`

---

## Step 2: Upload Updates to Mozilla Add-ons
1. Open **[addons.mozilla.org/developers/addons](https://addons.mozilla.org/developers/addons)** → **Focus Mode: Site Blocker, Shorts & Feed Hider** → **Upload New Version**.
2. **Upload file:** Select **`dist\focus-mode-firefox-v1.1.2.zip`**.
3. **Compatible applications:** Keep **Firefox** (Desktop) checked.
4. **Do you need to submit source code?** Select **No** *(Focus Mode uses plain, readable, unminified Vanilla JavaScript with zero bundlers, transpilers, or obfuscators)*.

---

## Step 3: Copy & Paste Listing Fields

### Name
`Focus Mode: Site Blocker, Shorts & Feed Hider`

### Add-on URL Slug (Live)
`focus-mode-site-blocker`

### Summary (Max 250 chars — 214 chars)
`Free, open-source, 100% local site blocker & social feed hider for Firefox. Hide YouTube Home, Shorts & social feeds on a 9–5 schedule, daily budget, or focus timer — replaced with calm art, countdown & Strict Mode.`

### Categories (Select up to 2 on Firefox Desktop)
- `Productivity`
- `Privacy & Security`

### License
`MIT License`

### Privacy Policy
*(Focus Mode declares `"data_collection_permissions": { "required": ["none"] }` in `manifest.json`, and you can also paste this into the optional Privacy Policy box)*:
```text
Focus Mode does not collect, transmit, sell, or share any personal data or browsing history. All schedules, blocked/allowed website lists, salted PBKDF2-SHA256 PIN hashes, custom calm photos, and 365-day usage statistics remain 100% locally on your device inside browser storage (storage.local). The extension makes zero external network requests and contains zero analytics or tracking scripts.
Full policy: https://arshadthottappali.github.io/Focus_mode_PC/privacy.html
```

### Homepage URL
`https://arshadthottappali.github.io/Focus_mode_PC/`

### Support Site / GitHub Issues URL
`https://github.com/arshadthottappali/Focus_mode_PC/issues`

### Detailed Description (AMO Supports Clean Formatting)
```text
Focus Mode is a 100% free, MIT open-source, local-only website blocker and social feed hider for Firefox Desktop (and Gecko browsers like Zen Browser, LibreWolf, Floorp, and Waterfox) — with zero subscriptions, zero accounts, and zero site-count limits.

Instead of relying on willpower, Focus Mode automatically hides algorithmic feeds and blocks distracting websites on a recurring schedule, daily time limit, or focus timer — replacing them with serene offline watercolor artwork and a live countdown showing how long until you're free.

30-SECOND GUIDED SETUP
• Simple First-Install Onboarding: Pick your focus hours, choose which feeds or websites distract you, and select your self-control level in 30 seconds — written in plain English.

CLEAN SOCIAL FEEDS (KEEP WORK & STUDY TOOLS USABLE)
• YouTube Controls: Hide the Home feed, Shorts (/shorts/, shelves, and sidebar tab), watch-page sidebar recommendations, and comments — while keeping YouTube Search and direct tutorial links working.
• Instagram Controls: Hide the Home feed, Reels, and Explore while keeping Direct Messages accessible.
• LinkedIn & X Controls: Optionally hide the LinkedIn Home feed (keeping Jobs and Messaging usable) and the X Home timeline (keeping Search and DMs usable).

FULL SITE BLOCKER, DAILY LIMITS & BREATHING PAUSE
• Unlimited Blocked Websites & Allow-Only Mode: Block any custom domain or URL path in one click right from the toolbar — or allow only your essential work and study domains during focus hours.
• Weekday 9–5 Schedule + One-Click Presets: Works out of the box Monday–Friday 9 AM – 5 PM, with quick presets for Deep Morning (8–12) and Sleep Guard (10 PM – 7 AM) plus unlimited custom and overnight schedules.
• Focus Right Now Timer: Start an instant session (25m, 1h, 2h, 4h, or custom) from the compact toolbar popup.
• Breathing Pause Before Opening: Add a calm 8-second breathing pause before opening borderline websites so you break unconscious tab-switching habits.
• Daily Time Limits: Automatically lock chosen domains until midnight after reaching your daily minutes or site-opens budget, with 80% warning notifications.

STRICT MODE, QUICK BREAKS & 15-MINUTE HARD-TASK PAUSE
• Self-Control Lock (Strict Mode): Locks the toolbar Off switch and prevents relaxing active schedules, blocked sites, or limits while still allowing stricter edits. Unlock early via a Typing Challenge + Cooldown, a salted PBKDF2 PIN (6+ characters, rate-limited), or choose Unbreakable until the timer finishes.
• Quick 5m Breaks + 15-Minute Hard-Task Safety Valve: Take up to two quick 5-minute breaks per day. If an urgent task comes up after quick breaks run out, complete a 44-character typing task + 25s cooldown for a 15-minute pause that automatically snaps back to Focus Mode when time is up.
• Calm Artwork + Upload Your Own Photos: Includes 4 original offline watercolor landscapes plus local upload for up to 6 of your own calm photos.
• 365-Day Interactive Local Stats & JSON Backup: Focus-aware tracking (pauses automatically when Firefox is unfocused or idle), clickable 7-day and 30-day charts, automatic Dark Mode, and 1-click local JSON Export/Import.

100% PRIVATE, FREE & OPEN SOURCE
• Zero ads, zero tracking, zero accounts, and zero external network requests.
• Website: https://arshadthottappali.github.io/Focus_mode_PC/
• Source code (MIT): https://github.com/arshadthottappali/Focus_mode_PC
```
