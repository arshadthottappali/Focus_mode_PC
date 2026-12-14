export const CALM_PICTURES = [
  {
    id: 'misty-lake',
    name: 'Misty Mountain Lake',
    path: 'assets/calm/misty-lake.jpg',
    quote: 'Still water reflects the sky clearly.'
  },
  {
    id: 'zen-garden',
    name: 'Morning Zen Garden',
    path: 'assets/calm/zen-garden.jpg',
    quote: 'Attention is the rarest and purest form of generosity.'
  },
  {
    id: 'pine-forest',
    name: 'Sunlit Pine Forest',
    path: 'assets/calm/pine-forest.jpg',
    quote: 'Do one thing slowly and well.'
  },
  {
    id: 'rainy-window',
    name: 'Rainy Hillside Window',
    path: 'assets/calm/rainy-window.jpg',
    quote: 'Your focus belongs to the life you are building.'
  }
];

export const DEFAULT_SETTINGS = {
  masterEnabled: true,

  // 'blocklist' (block listed feeds & sites) or 'allowlist' (block everything except allowedDomains)
  blockingMode: 'blocklist',

  // Surgical feed hiding for YouTube, Instagram, LinkedIn & X during active focus/detox
  feeds: {
    youtubeHome: true,
    youtubeShorts: true,
    youtubeRecommendations: false,
    youtubeComments: false,
    youtubeFullSite: false,
    instagramFeed: true,
    instagramReels: true,
    instagramExplore: true,
    instagramFullSite: false,
    linkedinFeed: false,
    xFeed: false
  },

  // Custom domains or URL keywords blocked in blocklist mode
  blockedSites: [
    'tiktok.com',
    'reddit.com',
    'x.com'
  ],

  // Domains that trigger a calm breathing pause ('one sec' style) before opening
  mindfulPauseSites: [],
  mindfulPauseSec: 8,

  // Domains allowed in allowlist mode
  allowedDomains: [
    'google.com',
    'docs.google.com',
    'github.com',
    'localhost'
  ],

  // Recurring scheduled lockouts (days: 0=Sun .. 6=Sat)
  schedules: [
    {
      id: 'workday-9-5',
      name: 'Workday Focus',
      enabled: true,
      days: [1, 2, 3, 4, 5],
      startTime: '09:00',
      endTime: '17:00'
    }
  ],

  // Usage-based daily lockouts (time in minutes, opens count; 0 = disabled)
  usageRules: [
    {
      id: 'usage-youtube',
      domain: 'youtube.com',
      enabled: false,
      maxMinutesPerDay: 30,
      maxOpensPerDay: 0,
      warnAtPercent: 80
    },
    {
      id: 'usage-instagram',
      domain: 'instagram.com',
      enabled: false,
      maxMinutesPerDay: 15,
      maxOpensPerDay: 0,
      warnAtPercent: 80
    }
  ],

  // Break & emergency access options
  breaks: {
    emergencyEnabled: true,
    emergencyDurationMin: 5,
    emergencyMaxPerDay: 2,
    hardPauseEnabled: true,
    hardPauseDurationMin: 15,
    hardPauseCodeLength: 44,
    hardPauseCooldownSec: 25,
    periodicEnabled: false,
    periodicWorkMin: 55,
    periodicBreakMin: 5
  },

  // Strict mode / circumvention protection (enabled by default so it's hard to cheat)
  strictMode: {
    enabled: true,
    // 'none' (unbreakable until timer ends), 'challenge' (type random text + wait), 'pin' (PBKDF2 PIN)
    unlockMethod: 'challenge',
    pinHash: '',
    challengeLength: 36,
    challengeCooldownSec: 20
  },

  // How a dark window answers when opened: 'soft' (curtain), 'breath' (8s breath), 'full' (shutters + Strict Mode)
  windowAnswer: 'full',

  // Active UI theme across Popup & Settings: 'classic' (v1 clean dashboard) or 'sky' (v2 Your Own Sky)
  uiTheme: 'classic',

  // Calm picture preference: 'rotate-daily', 'rotate-visit', or a picture id
  calmPictureMode: 'rotate-daily',

  // User-uploaded calm pictures: [{ id, name, dataUrl, quote }]
  customPictures: [],

  // Blocked-site screen theme: 'match' (follows uiTheme), 'classic' (calm nature photo + quote), or 'sky' (constellation & rooftops)
  overlayTheme: 'match'
};

export const DEFAULT_SKY_RUNTIME = {
  onboarded: false,
  since: null,
  evenings: {},
  sessions: [],
  putBackUntil: {},
  lastTick: 0,
  clockOffset: 0,
  away: null
};

export const DEFAULT_RUNTIME = {
  // Active on-demand Detox / Focus-Now session: { startedAt, endsAt, label } | null
  activeDetox: null,
  // Active break / step-out window: { startedAt, endsAt, type: 'emergency' | 'hard-pause' | 'periodic' } | null
  activeBreak: null,
  // Daily counters keyed by YYYY-MM-DD
  emergencyBreaksUsed: {},
  // Usage stats keyed by YYYY-MM-DD -> { [domain]: { seconds, opens, warned } }
  usageByDate: {},
  // Completed focus/detox session count
  completedDetoxCount: 0,
  // v2 "Your Own Sky" constellation & window state
  sky: structuredClone(DEFAULT_SKY_RUNTIME)
};
