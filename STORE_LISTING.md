# Chrome Web Store Listing Kit — Focus Mode

Copy and paste the fields below into the [Chrome Web Store Developer Console](https://chrome.google.com/webstore/devconsole).

---

## Name
`Focus Mode — Feed Blocker, Detox & Site Lockout`

## Short Description (132 chars max)
`Hide YouTube Home, Shorts & Instagram feeds on a schedule or Detox timer — replaced with calm art, live countdown & Strict Mode.`

## Category
`Productivity`

## Detailed Description
```text
Focus Mode is a free, open-source, privacy-first Chrome extension inspired by Lock Me Out and Digital Detox.

Instead of relying on willpower, Focus Mode automatically hides algorithmic feeds (YouTube Home, YouTube Shorts, Instagram Home, Reels & Explore) and blocks distracting websites on a schedule, daily usage budget, or timed Detox — replacing them with serene offline artwork and a live countdown showing how long until you're free.

KEY FEATURES
• Surgical Feed Hiding (Work-Friendly): Hide the YouTube Home feed and Shorts while keeping YouTube Search and direct video links working for tutorials. Hide the Instagram Home feed, Reels, and Explore while keeping DMs accessible — or toggle full-site blocking anytime.
• Weekday 9–5 Schedule + One-Click Presets: Works out of the box on weekdays 9 AM – 5 PM, with quick presets for Deep Morning (8–12) and Sleep Guard (10 PM – 7 AM) plus unlimited custom schedules.
• Calm Artwork + Upload Your Own + Live Countdown: Bundled with 4 original offline calm illustrations plus support for uploading up to 6 of your own calm photos, a "View art" toggle to fade out the card, and a live "You're free in Xh Ym Zs" countdown.
• One-Click Digital Detox & 1-Click Site Blocking: Start an instant timed Detox session (25m, 1h, 2h, 4h, or custom) or block the current website in 1 click right from the compact toolbar popup.
• Blocklist & Allowlist Modes: Block specific sites (Reddit, Facebook, X, TikTok, etc.) or switch to Allowlist Mode to block the entire web except essential work/study domains.
• Usage-Based Lockouts: Set daily time (minutes) or visit limits per website with 80% warning notifications and automatic lockout until midnight.
• Strict Mode ON by Default (Anti-Bypass Protection): Locks the toolbar Off switch and rejects lenient edits during active lockouts while still allowing stricter edits. Choose between Typing Challenge + Cooldown, PBKDF2-protected PIN (6+ chars, rate-limited), or Unbreakable until the timer ends.
• Built-in Breaks with Instant Re-Lock: Optional capped Emergency Breaks (e.g., 5 min) and Periodic Breaks (e.g., 5 min every 55 min) that automatically snap back to the calm screen when time is up.
• Automatic Calm Dark Mode & Private Local Stats: Adapts to Chrome/OS dark mode with a 7-day browsing chart and daily domain breakdown stored 100% locally.

100% PRIVATE & OPEN SOURCE
• Zero ads, zero tracking, zero external servers. All settings and stats stay in chrome.storage.local.
• Source code: https://github.com/arshadthottappali/Focus_mode_PC
• Optional support: https://buymeacoffee.com/arshadtp
```

---

## Permission Justifications (for the CWS Privacy Tab)

* **Single Purpose:** Helps users stay focused by hiding distracting social media feeds and blocking websites based on user-configured schedules, usage limits, or timed Detox sessions.
* **`storage`:** Stores user-configured schedules, blocked/allowed site lists, Strict Mode preferences, and local daily usage statistics on-device.
* **`alarms`:** Checks active schedules, Detox session end times, and break expirations in the background.
* **`tabs`:** Identifies the active tab's domain locally to enforce user-configured daily usage limits and display local browsing stats.
* **`idle`:** Pauses local usage-time tracking when the user steps away from the computer.
* **`notifications`:** Sends local browser notifications when approaching a daily usage limit or when a Detox session or break ends.
* **`http://*/*` and `https://*/*`:** Required to surgically hide feeds on YouTube and Instagram, block any user-specified distracting website in Blocklist Mode, and block non-whitelisted websites in Allowlist Mode.
* **Remote Code:** No remote code is used. All logic and calm images are bundled inside the extension.
* **Data Usage:** Certify that no user data is collected, transmitted, or sold.
* **Privacy Policy URL:** `https://github.com/arshadthottappali/Focus_mode_PC/blob/feat/focus-mode-extension/PRIVACY.md`
