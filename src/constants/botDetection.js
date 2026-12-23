/**
 * Patterns used to classify automated traffic separately from human visitors
 * without blocking crawlers, SEO bots, or social link-preview fetchers.
 */

// Automated headless browser engines often omit normal interactive telemetry or advertise headless flags.
export const HEADLESS_USER_AGENT_PATTERNS = [
  "headlesschrome",
  "puppeteer",
  "playwright",
  "selenium",
];

// Search crawlers, social preview fetchers (Meta/WhatsApp/X/LinkedIn), and CLI/script HTTP clients.
export const BOT_USER_AGENT_PATTERNS = [
  "bot",
  "crawl",
  "spider",
  "slurp",
  "facebookexternalhit",
  "facebot",
  "whatsapp",
  "twitterbot",
  "linkedinbot",
  "curl",
  "wget",
  "python-requests",
  "axios",
  "node-fetch",
];

// Cloud hosting, hyperscaler, and social-crawler ASNs/organizations rarely correspond to residential browsers.
export const CLOUD_CRAWLER_ISP_PATTERNS = [
  "amazon.com",
  "aws",
  "amazon data services",
  "facebook, inc.",
  "meta",
  "google llc",
  "google cloud",
  "microsoft corporation",
  "azure",
  "digitalocean",
  "hetzner",
  "ovh",
  "linode",
  "cloudflare",
];

// Burst threshold: >= 6 distinct paths from one IP in 60 seconds with a Direct referrer indicates automated scraping.
export const BURST_WINDOW_MS = 60 * 1000;
export const BURST_DISTINCT_PATH_THRESHOLD = 6;
