# Privacy Policy — Focus Mode Chrome Extension

**Last Updated:** December 2, 2026

Focus Mode is designed with strict privacy by default. Your browsing habits belong exclusively to you.

## 1. Data Collection & Transmission

**Focus Mode does not collect, transmit, sell, or share any personal data or browsing history.**

* All settings, schedules, blocked/allowed site lists, Strict Mode PIN hashes (PBKDF2-SHA256), and local usage statistics are stored **exclusively on your own device** using Chrome's `chrome.storage.local` API.
* Focus Mode makes **zero network requests** to external servers, analytics platforms, or third-party trackers.
* All calm artwork images are bundled offline inside the extension package.

## 2. Permissions Explained

Focus Mode requests only the permissions required for its core blocking and usage-limit features:

* `storage` — Saves your schedules, site rules, Strict Mode settings, and local usage statistics on your device.
* `alarms` — Runs background timers for scheduled lockouts, Detox sessions, and breaks.
* `tabs` & `idle` — Measures active browsing time per domain locally so usage-based daily limits and the private Usage Stats dashboard work accurately.
* `notifications` — Displays local browser notifications when you approach a daily usage limit or when a Detox session or break finishes.
* `http://*/*` & `https://*/*` — Required so you can hide YouTube/Instagram feeds, block any custom distracting website, or enforce Allowlist Mode.

## 3. Voluntary Support Links

Focus Mode includes an optional link to [Buy Me a Coffee](https://buymeacoffee.com/arshadtp) for users who wish to voluntarily support development. Clicking this link opens an external website governed by Buy Me a Coffee's own privacy policy. Focus Mode never accesses or receives any payment information.

## 4. Chrome Web Store User Data Policy

Focus Mode's use of information received from Chrome APIs adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements.

## 5. Contact

If you have questions about this privacy policy, open an issue on [GitHub](https://github.com/arshadthottappali/Focus_mode_PC).
