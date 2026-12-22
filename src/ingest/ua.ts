export type Visitor = { browser: string; browserVersion: number | null; os: string; device: 'mobile' | 'tablet' | 'desktop' };
export type Bot = { bot: string };

const knownBots = [
  'Googlebot', 'bingbot', 'GPTBot', 'ClaudeBot', 'Applebot', 'DuckDuckBot', 'YandexBot',
  'Baiduspider', 'AhrefsBot', 'SemrushBot', 'PetalBot', 'Bytespider', 'PerplexityBot',
];

// Order matters: Edge, Opera and Samsung UAs also contain "Chrome"; Chrome UAs also contain "Safari".
const browsers: [string, RegExp][] = [
  ['Edge', /Edg(?:e|A|iOS)?\/(\d+)/],
  ['Opera', /OPR\/(\d+)/],
  ['Samsung', /SamsungBrowser\/(\d+)/],
  ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
  ['Chrome', /(?:Chrome|CriOS)\/(\d+)/],
  ['Safari', /Version\/(\d+).*Safari/],
];

// iOS before macOS: iPhone UAs say "like Mac OS X".
const systems: [string, RegExp][] = [
  ['iOS', /iPhone|iPad|iPod/],
  ['Android', /Android/],
  ['Windows', /Windows/],
  ['macOS', /Macintosh|Mac OS X/],
  ['Linux', /Linux|X11|CrOS/],
];

export function parseUa(ua: string): Visitor | Bot {
  if (/bot|crawl|spider/i.test(ua)) {
    const lower = ua.toLowerCase();
    return { bot: knownBots.find(name => lower.includes(name.toLowerCase())) ?? 'other-bot' };
  }
  const browser = browsers.map(([name, re]) => [name, re.exec(ua)] as const).find(([, m]) => m);
  return {
    browser: browser?.[0] ?? 'Other',
    browserVersion: browser?.[1] ? Number(browser[1][1]) : null,
    os: systems.find(([, re]) => re.test(ua))?.[0] ?? 'Other',
    device: /iPad|Tablet/i.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))
      ? 'tablet'
      : /Mobi|iPhone|iPod|Android/.test(ua) ? 'mobile' : 'desktop',
  };
}
