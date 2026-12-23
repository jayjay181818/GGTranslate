// shared.js - Settings and usage helpers used by both background.js and popup.js

// Synced between the user's browsers. The content script can read these, so no secrets here.
const DEFAULTS = {
  enabled: true,
  color: '#ff69b4', // Hot Pink
  ignoredUsers: '',

  // Engine order. 'none' leaves a slot empty.
  priority1: 'gtx',
  priority2: 'official',
  priority3: 'local',

  // Free Google Translate (counted in requests). A limit of 0 turns the engine off.
  gtxHourlyLimit: 99,
  gtxDailyLimit: 1000,
  gtxRpm: 12, // 12 requests per minute = one every 5 seconds

  // Google Cloud (counted in characters). A limit of 0 turns the engine off.
  officialDailyLimit: 50000,
  officialMonthlyLimit: 495000, // Google's free 500,000 minus a 5,000 safety margin

  // Local LLM
  localUrl: 'http://localhost:1234/v1/chat/completions',
  localModel: 'local-model',
  localPrompt: 'You are a professional translator. Translate the following text to English. Return only the translated text, no explanations.'
};

const FREE_TIER_CHARS = 500000;
const ONE_HOUR_MS = 60 * 60 * 1000;

// Free Google and the daily Google Cloud limit reset at local midnight.
function dayKey(date = new Date()) {
  return date.toDateString();
}

// Google's billing month runs on Pacific Time. Months are numbered from 0, as in v0.1.0.
function billingMonthKey(date = new Date()) {
  const [month, year] = date
    .toLocaleString('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: 'numeric' })
    .split('/');
  return `${Number(month) - 1}-${year}`;
}

// Returns stored usage with any finished hour, day or month cleared.
function currentUsage(stored, date = new Date()) {
  const usage = stored || {};
  const today = dayKey(date);
  const month = billingMonthKey(date);
  const hourAgo = date.getTime() - ONE_HOUR_MS;
  return {
    gtxTimestamps: (usage.gtxTimestamps || []).filter((t) => t > hourAgo),
    gtxDay: today,
    gtxDaily: usage.gtxDay === today ? usage.gtxDaily || 0 : 0,
    officialDay: today,
    officialDailyChars: usage.officialDay === today ? usage.officialDailyChars || 0 : 0,
    officialMonth: month,
    officialMonthlyChars: usage.officialMonth === month ? usage.officialMonthlyChars || 0 : 0
  };
}

// The manifest only grants access to these two hosts.
function isAllowedLocalUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}
