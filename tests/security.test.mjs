import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { DEFAULT_SETTINGS, DEFAULT_RUNTIME } from '../src/shared/defaults.js';
import {
  evaluateUrlPolicy,
  validateStrictSettingsChange,
  hashPin,
  verifyPin,
  generateChallengeString,
  urlMatchesPattern,
  extractDomainFromUrl,
  mergeSettings,
  pickCalmPicture,
  isValidCustomImageDataUrl
} from '../src/shared/engine.js';

const ROOT = path.resolve(import.meta.dirname, '..');

function makeLocalDate(year, month1, day, hour, minute = 0) {
  return new Date(year, month1 - 1, day, hour, minute, 0, 0);
}

test('URL parser rejects non-HTTP(S) schemes and domain spoofing', () => {
  assert.equal(extractDomainFromUrl('javascript:alert(1)'), '');
  assert.equal(extractDomainFromUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(extractDomainFromUrl('chrome://extensions'), '');
  assert.equal(extractDomainFromUrl('file:///etc/passwd'), '');

  assert.equal(urlMatchesPattern('https://evil-youtube.com/', 'youtube.com'), false);
  assert.equal(urlMatchesPattern('https://youtube.com.evil.com/', 'youtube.com'), false);
  assert.equal(urlMatchesPattern('https://m.youtube.com/watch?v=1', 'youtube.com'), true);
  assert.equal(urlMatchesPattern('https://www.reddit.com/r/js', 'reddit.com'), true);
});

test('Case-insensitive path & mobile domain bypass attempts are blocked', () => {
  const wed1100 = makeLocalDate(2026, 12, 2, 11, 0);

  const upperShorts = evaluateUrlPolicy('https://www.youtube.com/SHORTS/xyz', DEFAULT_SETTINGS, DEFAULT_RUNTIME, wed1100);
  assert.equal(upperShorts.action, 'block-full');

  const mobileIgFeed = evaluateUrlPolicy('https://m.instagram.com/', DEFAULT_SETTINGS, DEFAULT_RUNTIME, wed1100);
  assert.equal(mobileIgFeed.action, 'hide-feed');

  const upperReels = evaluateUrlPolicy('https://www.instagram.com/REELS/123', DEFAULT_SETTINGS, DEFAULT_RUNTIME, wed1100);
  assert.equal(upperReels.action, 'block-full');

  const upperExplore = evaluateUrlPolicy('https://www.instagram.com/ExPlOrE/', DEFAULT_SETTINGS, DEFAULT_RUNTIME, wed1100);
  assert.equal(upperExplore.action, 'block-full');
});

test('Strict Mode rejects all circumvention attempts during active lockout', async () => {
  const wed1100 = makeLocalDate(2026, 12, 2, 11, 0);
  const base = structuredClone(DEFAULT_SETTINGS);
  base.strictMode.enabled = true;
  base.strictMode.unlockMethod = 'none';
  base.strictMode.pinHash = await hashPin('secret99');
  base.usageRules[0].enabled = true;
  base.usageRules[0].maxMinutesPerDay = 20;
  base.usageRules[0].maxOpensPerDay = 5;

  // 1. Weakening unlockMethod (none -> pin or challenge)
  const weakenUnlock = structuredClone(base);
  weakenUnlock.strictMode.unlockMethod = 'challenge';
  assert.equal(validateStrictSettingsChange(base, weakenUnlock, DEFAULT_RUNTIME, wed1100).allowed, false);

  // 2. Shortening challenge length or cooldown
  const shorterChal = structuredClone(base);
  shorterChal.strictMode.challengeLength = 12;
  assert.equal(validateStrictSettingsChange(base, shorterChal, DEFAULT_RUNTIME, wed1100).allowed, false);

  const shorterCool = structuredClone(base);
  shorterCool.strictMode.challengeCooldownSec = 5;
  assert.equal(validateStrictSettingsChange(base, shorterCool, DEFAULT_RUNTIME, wed1100).allowed, false);

  // 3. Overwriting PIN during lockout
  const changePin = structuredClone(base);
  changePin.strictMode.pinHash = await hashPin('0000');
  assert.equal(validateStrictSettingsChange(base, changePin, DEFAULT_RUNTIME, wed1100).allowed, false);

  // 4. Raising maxOpensPerDay
  const raiseOpens = structuredClone(base);
  raiseOpens.usageRules[0].maxOpensPerDay = 10;
  assert.equal(validateStrictSettingsChange(base, raiseOpens, DEFAULT_RUNTIME, wed1100).allowed, false);

  // 5. Enabling periodic breaks during lockout
  const enablePeriodic = structuredClone(base);
  enablePeriodic.breaks.periodicEnabled = true;
  assert.equal(validateStrictSettingsChange(base, enablePeriodic, DEFAULT_RUNTIME, wed1100).allowed, false);

  // 6. Leaving Allowlist Mode during lockout
  const allowBase = structuredClone(base);
  allowBase.blockingMode = 'allowlist';
  const leaveAllow = structuredClone(allowBase);
  leaveAllow.blockingMode = 'blocklist';
  assert.equal(validateStrictSettingsChange(allowBase, leaveAllow, DEFAULT_RUNTIME, wed1100).allowed, false);

  // 7. Adding a new domain to Allowlist during lockout
  const addAllowed = structuredClone(allowBase);
  addAllowed.allowedDomains.push('youtube.com');
  assert.equal(validateStrictSettingsChange(allowBase, addAllowed, DEFAULT_RUNTIME, wed1100).allowed, false);

  // 8. Weakening or enabling 15-minute Hard-Task Pause during lockout
  const longerHardPause = structuredClone(base);
  longerHardPause.breaks.hardPauseDurationMin = 30;
  assert.equal(validateStrictSettingsChange(base, longerHardPause, DEFAULT_RUNTIME, wed1100).allowed, false);

  const shorterHardCode = structuredClone(base);
  shorterHardCode.breaks.hardPauseCodeLength = 12;
  assert.equal(validateStrictSettingsChange(base, shorterHardCode, DEFAULT_RUNTIME, wed1100).allowed, false);

  const noHardBase = structuredClone(base);
  noHardBase.breaks.hardPauseEnabled = false;
  const enableHardDuringLock = structuredClone(noHardBase);
  enableHardDuringLock.breaks.hardPauseEnabled = true;
  assert.equal(validateStrictSettingsChange(noHardBase, enableHardDuringLock, DEFAULT_RUNTIME, wed1100).allowed, false);
});

test('PBKDF2 PIN hashing uses unique random salts and verifies accurately', async () => {
  const h1 = await hashPin('my-strong-pin');
  const h2 = await hashPin('my-strong-pin');
  assert.ok(h1.startsWith('pbkdf2$'));
  assert.notEqual(h1, h2, 'Each hash must use a unique random salt');

  assert.equal(await verifyPin('my-strong-pin', h1), true);
  assert.equal(await verifyPin('my-strong-pin', h2), true);
  assert.equal(await verifyPin('wrong-pin', h1), false);
  assert.equal(await verifyPin('my-strong-pin', 'invalid-hash-format'), false);
  assert.equal(await verifyPin('my-strong-pin', ''), false);
});

test('Challenge generator clamps length and produces unique cryptographically random codes', () => {
  const c1 = generateChallengeString(36);
  const c2 = generateChallengeString(36);
  assert.equal(c1.length, 36);
  assert.notEqual(c1, c2);
  assert.equal(generateChallengeString(2).length, 12);
  assert.equal(generateChallengeString(999).length, 80);
});

test('mergeSettings bounds untrusted list sizes to prevent memory/CPU DoS', () => {
  const huge = Array.from({ length: 2000 }, (_, i) => `site${i}.example.com`);
  const merged = mergeSettings({ blockedSites: huge, blockingMode: 'invalid-mode' });
  assert.equal(merged.blockedSites.length, 500);
  assert.equal(merged.blockingMode, 'blocklist');
});

test('Static security audit: manifest, CSP hygiene, no eval/inline handlers, sender authorization', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.name.length <= 75, `manifest.name must be <= 75 chars (got ${manifest.name.length})`);
  assert.ok(manifest.description.length <= 132, `manifest.description must be <= 132 chars (got ${manifest.description.length})`);

  const fxManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.firefox.json'), 'utf8'));
  assert.equal(fxManifest.manifest_version, 3);
  assert.equal(fxManifest.version, manifest.version, 'Chrome and Firefox manifests must have identical version');
  assert.match(
    fxManifest.browser_specific_settings?.gecko?.id || '',
    /^[a-zA-Z0-9-._]+@[a-zA-Z0-9-._]+$/,
    'Firefox manifest must declare a valid email-style gecko.id'
  );
  assert.ok(
    parseFloat(fxManifest.browser_specific_settings?.gecko?.strict_min_version || '0') >= 142,
    'Firefox strict_min_version must be >= 142.0 so AMO validates data_collection_permissions with zero warnings'
  );
  assert.deepEqual(
    fxManifest.browser_specific_settings?.gecko?.data_collection_permissions?.required,
    ['none'],
    'Firefox manifest must declare zero data collection (required: ["none"])'
  );
  assert.equal(
    fxManifest.browser_specific_settings?.gecko?.data_collection_permissions?.has_previous_consent,
    undefined,
    'has_previous_consent is reserved by Mozilla AMO'
  );
  assert.equal(fxManifest.applications, undefined, 'Deprecated applications key must not be present in MV3');
  assert.ok(Array.isArray(fxManifest.background?.scripts), 'Firefox MV3 manifest must declare background.scripts');
  for (const scriptRel of fxManifest.background.scripts) {
    assert.equal(fs.existsSync(path.join(ROOT, scriptRel)), true, `Missing Firefox background script: ${scriptRel}`);
  }
  assert.equal(
    fs.existsSync(path.join(ROOT, fxManifest.options_ui?.page || '')),
    true,
    'Firefox options_ui.page must exist on disk'
  );
  for (const war of fxManifest.web_accessible_resources || []) {
    assert.equal(war.use_dynamic_url, undefined, 'Chrome-only use_dynamic_url should be omitted in Firefox manifest');
  }

  // Ensure no .js or .html files are exposed as web_accessible_resources in either manifest
  for (const m of [manifest, fxManifest]) {
    for (const war of m.web_accessible_resources || []) {
      for (const res of war.resources || []) {
        assert.equal(/\.js$/i.test(res), false, `JS should not be web_accessible: ${res}`);
        assert.equal(/\.html$/i.test(res), false, `HTML should not be web_accessible: ${res}`);
      }
    }
  }

  // Scan all JS & HTML files under src/
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|html)$/.test(entry.name)) files.push(full);
    }
  }
  walk(path.join(ROOT, 'src'));

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file);
    assert.equal(/\beval\s*\(/.test(content), false, `eval() found in ${rel}`);
    assert.equal(/\bnew\s+Function\s*\(/.test(content), false, `new Function() found in ${rel}`);
    assert.equal(/\bdocument\.write\s*\(/.test(content), false, `document.write() found in ${rel}`);
    if (file.endsWith('.js')) {
      assert.equal(
        /\.innerHTML\s*=\s*`[^`]*\$\{/.test(content),
        false,
        `Dynamic template-literal innerHTML (triggers Mozilla AMO warning) found in ${rel}`
      );
    }
    if (file.endsWith('.html')) {
      assert.equal(/\son[a-z]+\s*=/i.test(content), false, `Inline event handler found in ${rel}`);
      assert.equal(/<script[^>]+src=["']https?:/i.test(content), false, `Remote script found in ${rel}`);
    }
  }

  // Ensure service worker enforces sender checks, does not trust client bypassVerified,
  // and does not reject options_page tabs via `if (sender.tab) return false`
  const sw = fs.readFileSync(path.join(ROOT, 'src/background/service-worker.js'), 'utf8');
  assert.equal(sw.includes('bypassVerified'), false, 'Service worker must not trust client bypassVerified flag');
  assert.equal(sw.includes('isExtensionPageSender'), true, 'Service worker must verify extension-page sender');
  assert.equal(/if\s*\(\s*sender\.tab\s*\)\s*return\s+false/.test(sw), false, 'Must not block options_page tabs');
});

test('Custom calm picture validation allows raster data URLs and rejects SVG/remote/XSS payloads', () => {
  const validJpg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';
  const badSvg = 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+';
  const badHttp = 'https://evil.example.com/tracker.jpg';

  assert.equal(isValidCustomImageDataUrl(validJpg), true);
  assert.equal(isValidCustomImageDataUrl(badSvg), false);
  assert.equal(isValidCustomImageDataUrl(badHttp), false);

  const merged = mergeSettings({
    customPictures: [
      { id: 'c1', name: 'My Photo', quote: 'Breathe', dataUrl: validJpg },
      { id: 'c2', name: 'Evil SVG', quote: 'x', dataUrl: badSvg },
      { id: 'c3', name: 'Remote', quote: 'x', dataUrl: badHttp }
    ]
  });
  assert.equal(merged.customPictures.length, 1);
  assert.equal(merged.customPictures[0].id, 'c1');

  const picked = pickCalmPicture('c1', new Date(), merged.customPictures);
  assert.equal(picked.id, 'c1');
  assert.equal(picked.dataUrl, validJpg);
});
