/* Google Tag Manager (GTM-TGCL54ZQ) conversion & engagement events for promotional website only.
 * Note: This file lives strictly in /docs (GitHub Pages) and is NEVER packaged into the Chrome extension.
 */
(() => {
  window.dataLayer = window.dataLayer || [];

  function pushEvent(eventName, params = {}) {
    window.dataLayer.push({
      event: eventName,
      page_path: window.location.pathname,
      page_title: document.title,
      ...params
    });
  }

  window.fmTrack = pushEvent;

  // Capture inbound UTM campaign parameters once per session for attribution in GTM / GA4
  try {
    const search = new URLSearchParams(window.location.search);
    const utmSource = search.get('utm_source');
    if (utmSource) {
      pushEvent('campaign_landing', {
        utm_source: utmSource,
        utm_medium: search.get('utm_medium') || '',
        utm_campaign: search.get('utm_campaign') || ''
      });
    }
  } catch {
    // Ignore malformed query strings
  }

  document.addEventListener('DOMContentLoaded', () => {
    // Track all Chrome Web Store install CTAs
    document.querySelectorAll('a[href*="chrome.google.com/webstore/detail/inbkpfijjhgphphmgochpgaelghlkafg"]').forEach((link) => {
      link.addEventListener('click', () => {
        pushEvent('install_click', {
          browser_target: 'chrome',
          cta_id: link.id || 'cws-link',
          cta_location: link.dataset.cta || link.id || 'page',
          cta_text: (link.textContent || '').trim().slice(0, 60)
        });
      });
    });

    // Track Firefox Add-ons / Firefox install CTAs
    document.querySelectorAll('a[data-browser="firefox"], a[href*="addons.mozilla.org"]').forEach((link) => {
      link.addEventListener('click', () => {
        pushEvent('install_click', {
          browser_target: 'firefox',
          cta_id: link.id || 'firefox-link',
          cta_location: link.dataset.cta || link.id || 'page',
          cta_text: (link.textContent || '').trim().slice(0, 60)
        });
      });
    });

    // Track GitHub repository clicks
    document.querySelectorAll('a[href*="github.com/arshadthottappali/Focus_mode_PC"]').forEach((link) => {
      link.addEventListener('click', () => {
        pushEvent('github_click', {
          cta_id: link.id || 'github-link',
          cta_location: link.dataset.cta || link.id || 'page'
        });
      });
    });

    // Track Buy Me a Coffee voluntary support clicks
    document.querySelectorAll('a[href*="buymeacoffee.com/arshadtp"]').forEach((link) => {
      link.addEventListener('click', () => {
        pushEvent('support_click', {
          cta_id: link.id || 'coffee-link',
          cta_location: link.dataset.cta || link.id || 'footer'
        });
      });
    });

    // Wire Share buttons (copy link / social share)
    document.querySelectorAll('[data-share]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const channel = btn.dataset.share;
        const shareUrl = 'https://arshadthottappali.github.io/Focus_mode_PC/?utm_source=share&utm_medium=' + encodeURIComponent(channel);
        const shareText = 'Focus Mode — a 100% free, open-source Chrome extension that hides YouTube Shorts & social feeds while keeping Search and DMs working:';

        pushEvent('share_click', { share_channel: channel });

        if (channel === 'copy') {
          try {
            await navigator.clipboard.writeText('https://arshadthottappali.github.io/Focus_mode_PC/');
            const orig = btn.textContent;
            btn.textContent = '✓ Link Copied';
            setTimeout(() => {
              btn.textContent = orig;
            }, 2200);
          } catch {
            window.prompt('Copy link:', 'https://arshadthottappali.github.io/Focus_mode_PC/');
          }
        } else if (channel === 'x') {
          window.open(
            `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`,
            '_blank',
            'noopener,noreferrer'
          );
        } else if (channel === 'reddit') {
          window.open(
            `https://www.reddit.com/submit?url=${encodeURIComponent(shareUrl)}&title=${encodeURIComponent(shareText)}`,
            '_blank',
            'noopener,noreferrer'
          );
        } else if (channel === 'linkedin') {
          window.open(
            `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`,
            '_blank',
            'noopener,noreferrer'
          );
        }
      });
    });
  });
})();
