#!/usr/bin/env node
'use strict';
/**
 * ============================================================================
 *  fbtoolbot — All-in-One Standalone Single-File Telegram Bot (v8.4)
 * ============================================================================
 *  Zero external npm dependencies! Works in ANY folder (no package.json needed).
 *  Requires only Node.js >= 18 and `curl`.
 *
 *  Quick Start (Any VPS / Render / Railway / Pterodactyl / Termux / PC):
 *    export TELEGRAM_BOT_TOKEN="your_bot_token"
 *    export TELEGRAM_ADMIN_ID="7831629041"
 *    export TELEGRAM_ADMIN_USERNAME="@CODINGJAMES_X"
 *    node fbtoolbot.js
 * ============================================================================
 */

(async () => {
const { default: fs } = await import('node:fs');
const { default: path } = await import('node:path');
const { default: crypto } = await import('node:crypto');
const { default: net } = await import('node:net');
const { default: http } = await import('node:http');
const { default: https } = await import('node:https');
const { default: readline } = await import('node:readline');
const { default: zlib } = await import('node:zlib');
const { spawn } = await import('node:child_process');

const BOT_DIR = process.argv[1] ? path.dirname(path.resolve(process.argv[1])) : process.cwd();

// ----------------------------------------------------------------------------
// 1. CLI Args & Zero-Dep .env Loader
// ----------------------------------------------------------------------------
function parseCliArgs(argv) {
  const out = {};
  for (const arg of argv.slice(2)) {
    if (arg.startsWith('--token=')) out.token = arg.slice('--token='.length).trim();
    else if (arg.startsWith('--admin-id=')) out.adminId = arg.slice('--admin-id='.length).trim();
    else if (arg.startsWith('--admin-user=')) out.adminUser = arg.slice('--admin-user='.length).trim();
    else if (arg.startsWith('--data-dir=')) out.dataDir = arg.slice('--data-dir='.length).trim();
    else if (arg.startsWith('--port=')) out.port = arg.slice('--port='.length).trim();
    else if (arg === '--diag' || arg === '--check') out.diag = true;
  }
  return out;
}

function loadLocalEnvFile(dir) {
  const envPath = path.join(dir, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const raw = fs.readFileSync(envPath, 'utf-8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch {
    // ignore malformed .env
  }
}

loadLocalEnvFile(BOT_DIR);
const CLI = parseCliArgs(process.argv);

const DEFAULT_ADMIN_ID = (CLI.adminId || process.env.TELEGRAM_ADMIN_ID || '7831629041').trim();
const DEFAULT_ADMIN_USERNAME = (CLI.adminUser || process.env.TELEGRAM_ADMIN_USERNAME || '@CODINGJAMES_X').trim();
const DEFAULT_OWNER_URL = (process.env.TELEGRAM_OWNER_URL || 'https://t.me/CODINGJAMES_X').trim();
const DEFAULT_CHANNEL_URL = (process.env.TELEGRAM_CHANNEL_URL || 'https://t.me/EarnAirdropX').trim();
const DEFAULT_BRAND_NAME = (process.env.BOT_BRAND_NAME || 'JEME').trim();

const DATA_ROOT = path.resolve(
  CLI.dataDir || process.env.FBTOOLS_DATA_DIR || path.join(BOT_DIR, 'fbtoolbot_data')
);
if (!fs.existsSync(DATA_ROOT)) {
  fs.mkdirSync(DATA_ROOT, { recursive: true });
}

const FILES = {
  proxies: path.join(DATA_ROOT, 'global_proxies.txt'),
  debugLog: path.join(DATA_ROOT, 'system_debug.log'),
  botSettings: path.join(DATA_ROOT, 'bot_settings.json'),
  botUsers: path.join(DATA_ROOT, 'bot_users.json'),
  botUsersDir: path.join(DATA_ROOT, 'users'),
  dataDb: path.join(BOT_DIR, 'data.db'),
  pidFile: path.join(DATA_ROOT, 'bot.pid'),
};
if (!fs.existsSync(FILES.botUsersDir)) {
  fs.mkdirSync(FILES.botUsersDir, { recursive: true });
}

let dataDbSyncInFlight = false;
function syncToDataDb() {
  if (dataDbSyncInFlight) return;
  dataDbSyncInFlight = true;
  try {
    let settings = {};
    try {
      if (fs.existsSync(FILES.botSettings)) {
        settings = JSON.parse(fs.readFileSync(FILES.botSettings, 'utf-8')) || {};
      }
    } catch {
      settings = {};
    }
    let usersMap = {};
    try {
      if (fs.existsSync(FILES.botUsers)) {
        usersMap = JSON.parse(fs.readFileSync(FILES.botUsers, 'utf-8')) || {};
      }
    } catch {
      usersMap = {};
    }
    const globalProxies = fs.existsSync(FILES.proxies)
      ? fs.readFileSync(FILES.proxies, 'utf-8').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
      : [];

    const usersData = {};
    if (fs.existsSync(FILES.botUsersDir)) {
      for (const uid of fs.readdirSync(FILES.botUsersDir)) {
        if (!/^\d{1,20}$/.test(uid)) continue;
        const uDir = path.join(FILES.botUsersDir, uid);
        const pFile = path.join(uDir, 'proxies.txt');
        const pendFile = path.join(uDir, 'pending.json');
        const accFile = path.join(uDir, 'accounts.jsonl');
        const cfgFile = path.join(uDir, 'config.json');

        const proxies = fs.existsSync(pFile)
          ? fs.readFileSync(pFile, 'utf-8').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
          : [];
        let pending = [];
        try {
          if (fs.existsSync(pendFile)) pending = JSON.parse(fs.readFileSync(pendFile, 'utf-8')) || [];
        } catch {
          pending = [];
        }
        let accounts = [];
        try {
          if (fs.existsSync(accFile)) {
            accounts = fs.readFileSync(accFile, 'utf-8')
              .split(/\r?\n/)
              .filter(Boolean)
              .map((l) => { try { return JSON.parse(l); } catch { return null; } })
              .filter(Boolean);
          }
        } catch {
          accounts = [];
        }
        let config = null;
        try {
          if (fs.existsSync(cfgFile)) config = JSON.parse(fs.readFileSync(cfgFile, 'utf-8'));
        } catch {
          config = null;
        }
        usersData[uid] = { config, proxies, pending, accounts };
      }
    }

    const payload = {
      version: '1.1',
      savedAt: new Date().toISOString(),
      settings,
      globalProxies,
      usersMap,
      usersData,
    };
    fs.writeFileSync(FILES.dataDb, JSON.stringify(payload, null, 2), 'utf-8');

    if (fs.existsSync(path.join(BOT_DIR, '.git'))) {
      const runGit = (args) =>
        new Promise((resolve) => {
          const g = spawn('git', args, { cwd: BOT_DIR, stdio: 'ignore' });
          g.on('error', () => resolve());
          g.on('close', () => resolve());
        });
      (async () => {
        await runGit(['config', '--global', 'user.name', 'KUP Bot Auto Backup']);
        await runGit(['config', '--global', 'user.email', 'bot@kupsms.bot']);
        await runGit(['add', 'data.db', 'fbtoolbot_data/']);
        await runGit(['commit', '-m', 'Auto-sync user data.db & storage [skip ci]']);
        await runGit(['push', 'origin', 'main']);
      })().catch(() => {});
    }
  } catch {
    // ignore
  } finally {
    dataDbSyncInFlight = false;
  }
}

function restoreFromDataDb() {
  try {
    if (!fs.existsSync(FILES.dataDb)) return;
    const parsed = JSON.parse(fs.readFileSync(FILES.dataDb, 'utf-8'));
    if (!parsed || typeof parsed !== 'object') return;

    if (parsed.settings && !fs.existsSync(FILES.botSettings)) {
      fs.writeFileSync(FILES.botSettings, JSON.stringify(parsed.settings, null, 2), 'utf-8');
    }
    if (Array.isArray(parsed.globalProxies) && parsed.globalProxies.length > 0 && !fs.existsSync(FILES.proxies)) {
      fs.writeFileSync(FILES.proxies, parsed.globalProxies.join('\n') + '\n', 'utf-8');
    }
    if (parsed.usersMap && !fs.existsSync(FILES.botUsers)) {
      fs.writeFileSync(FILES.botUsers, JSON.stringify(parsed.usersMap, null, 2), 'utf-8');
    }
    if (parsed.usersData && typeof parsed.usersData === 'object') {
      for (const [uid, uData] of Object.entries(parsed.usersData)) {
        if (!/^\d{1,20}$/.test(uid) || !uData || typeof uData !== 'object') continue;
        const uDir = path.join(FILES.botUsersDir, uid);
        if (!fs.existsSync(uDir)) fs.mkdirSync(uDir, { recursive: true });

        const cfgFile = path.join(uDir, 'config.json');
        const pFile = path.join(uDir, 'proxies.txt');
        const pendFile = path.join(uDir, 'pending.json');
        const accFile = path.join(uDir, 'accounts.jsonl');

        if (uData.config && !fs.existsSync(cfgFile)) {
          fs.writeFileSync(cfgFile, JSON.stringify(uData.config, null, 2), 'utf-8');
        }
        if (Array.isArray(uData.proxies) && !fs.existsSync(pFile)) {
          fs.writeFileSync(pFile, uData.proxies.join('\n') + (uData.proxies.length ? '\n' : ''), 'utf-8');
        }
        if (Array.isArray(uData.pending) && !fs.existsSync(pendFile)) {
          fs.writeFileSync(pendFile, JSON.stringify(uData.pending, null, 2), 'utf-8');
        }
        if (Array.isArray(uData.accounts) && !fs.existsSync(accFile)) {
          const ordered = parsed.version === '1.0' ? [...uData.accounts].reverse() : uData.accounts;
          const lines = ordered.map((a) => JSON.stringify(a)).join('\n') + (ordered.length ? '\n' : '');
          fs.writeFileSync(accFile, lines, 'utf-8');
        }
      }
    }
  } catch {
    // ignore
  }
}

restoreFromDataDb();

// ----------------------------------------------------------------------------
// 2. Engine Constants & Utilities
// ----------------------------------------------------------------------------
const PC_RECOVERY_PRESETS = [
  { id: 'www_identify', label: 'www.../login/identify/', url: 'https://www.facebook.com/login/identify/' },
  { id: 'm_login', label: 'm.../login/', url: 'https://m.facebook.com/login/' },
  { id: 'www_login', label: 'www.../login/', url: 'https://www.facebook.com/login/' },
  { id: 'www_hacked', label: 'www.../hacked/', url: 'https://www.facebook.com/hacked/' },
  { id: 'm_identify', label: 'm.../login/identify/', url: 'https://m.facebook.com/login/identify/?ctx=recover' },
];

const PC_FB_ALLOWED_HOSTS = new Set([
  'facebook.com',
  'www.facebook.com',
  'm.facebook.com',
  'mbasic.facebook.com',
  'touch.facebook.com',
  'web.facebook.com',
]);

function normalizePcRecoveryUrls(input, { fallbackToDefaults = true } = {}) {
  const rawItems = Array.isArray(input)
    ? input
    : String(input || '')
        .split(/[\r\n,\s|]+/)
        .map((s) => s.trim())
        .filter(Boolean);
  const out = [];
  const seen = new Set();
  for (const item of rawItems) {
    let candidate = String(item || '').trim();
    if (!candidate) continue;
    if (!/^https?:\/\//i.test(candidate)) {
      if (/^(?:www\.|m\.|mbasic\.|touch\.|web\.)?facebook\.com\//i.test(candidate)) {
        candidate = `https://${candidate}`;
      } else {
        continue;
      }
    }
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'https:') continue;
      const host = parsed.hostname.toLowerCase();
      if (!PC_FB_ALLOWED_HOSTS.has(host)) continue;
      parsed.hash = '';
      if (!parsed.pathname) parsed.pathname = '/';
      const finalUrl = parsed.toString();
      if (!seen.has(finalUrl)) {
        seen.add(finalUrl);
        out.push(finalUrl);
      }
      if (out.length >= 8) break;
    } catch {
      // ignore invalid URL
    }
  }
  if (out.length === 0 && fallbackToDefaults) {
    return PC_RECOVERY_PRESETS.slice(0, 4).map((p) => p.url);
  }
  return out;
}

const DEFAULT_CONFIG = {
  password: '',
  cc: '880',
  proxy: '',
  delay: 1,
  retries: 4,
  timeout: 18,
  threads: 4,
  skip_probe: true,
  fresh_id: true,
  strict_proxy: true,
  precheck_gql: true,
  proxy_saver: true,
  gql_via_direct: true,
  checker_use_proxy: false,
  auto_proxy_refresh: true,
  auto_proxy_country: true,
  auto_otp_resend: 2,
  pc_otp_resends: 3,
  pc_recovery_urls: PC_RECOVERY_PRESETS.slice(0, 4).map((p) => p.url),
  engine_mode: 'hybrid',
  proxy_mode: 'rotate',
  fb_tools_password: '',
  fb_tools_source: '2oo9',
  fb_tools_2oo9_range: '',
  fb_tools_2oo9_range_label: '',
  fb_tools_2oo9_sid: '',
  fb_tools_human_delay: true,
  batch: 0,
  resume_mode: true,
};

const FB_REG_BASE = 'https://limited.facebook.com';
const FB_GRAPHQL_URL = 'https://www.facebook.com/api/graphql/';
const DEFAULT_FB_LSD = 'AdS-QY2mYrCcHP7sVf7ynTA6vTc';
const DEFAULT_GQL_CIPHER =
  'AdAtB3O832KrYgWu2c7Jm2mNWOdAALA9wNFKJ_043RSsW27RSXXjhlBd0Cr8rGn-' +
  'lIwgDuQU-CNQILiqKbqFW0GZop7nLgDVhClntKlePmNpHzT4ESf47v-lTUCNV3L-' +
  'ikw70LhayHi30trSUJqk-Rvmaost-m0CTl60dFiIcbLNhGmQ8uggs-M1wfu04K' +
  'QJvOQBDLwohSr7f_yRqkDGj98Ra-1S2N77k17Fqxu8N84cEWWTyv4qW6ySj7GI' +
  '7CYYhD8QZDTzMxXcImxAr_Y';
const DEFAULT_GQL_JAZOEST = '22291';
const DEFAULT_GQL_DOC_ID = '27012969198380071';

const COUNTRY_MAP = {
  '880': ['Bangladesh', 'BD'],
  '91': ['India', 'IN'],
  '92': ['Pakistan', 'PK'],
  '1': ['United States', 'US'],
  '44': ['United Kingdom', 'GB'],
  '61': ['Australia', 'AU'],
  '64': ['New Zealand', 'NZ'],
  '62': ['Indonesia', 'ID'],
  '60': ['Malaysia', 'MY'],
  '65': ['Singapore', 'SG'],
  '63': ['Philippines', 'PH'],
  '84': ['Vietnam', 'VN'],
  '66': ['Thailand', 'TH'],
  '855': ['Cambodia', 'KH'],
  '856': ['Laos', 'LA'],
  '852': ['Hong Kong', 'HK'],
  '886': ['Taiwan', 'TW'],
  '95': ['Myanmar', 'MM'],
  '94': ['Sri Lanka', 'LK'],
  '977': ['Nepal', 'NP'],
  '975': ['Bhutan', 'BT'],
  '960': ['Maldives', 'MV'],
  '93': ['Afghanistan', 'AF'],
  '98': ['Iran', 'IR'],
  '964': ['Iraq', 'IQ'],
  '963': ['Syria', 'SY'],
  '962': ['Jordan', 'JO'],
  '961': ['Lebanon', 'LB'],
  '970': ['Palestine', 'PS'],
  '966': ['Saudi Arabia', 'SA'],
  '971': ['UAE', 'AE'],
  '967': ['Yemen', 'YE'],
  '968': ['Oman', 'OM'],
  '965': ['Kuwait', 'KW'],
  '974': ['Qatar', 'QA'],
  '973': ['Bahrain', 'BH'],
  '90': ['Turkey', 'TR'],
  '86': ['China', 'CN'],
  '81': ['Japan', 'JP'],
  '82': ['South Korea', 'KR'],
  '976': ['Mongolia', 'MN'],
  '992': ['Tajikistan', 'TJ'],
  '993': ['Turkmenistan', 'TM'],
  '994': ['Azerbaijan', 'AZ'],
  '995': ['Georgia', 'GE'],
  '996': ['Kyrgyzstan', 'KG'],
  '998': ['Uzbekistan', 'UZ'],
  '7': ['Russia', 'RU'],
  '380': ['Ukraine', 'UA'],
  '375': ['Belarus', 'BY'],
  '374': ['Armenia', 'AM'],
  '373': ['Moldova', 'MD'],
  '33': ['France', 'FR'],
  '34': ['Spain', 'ES'],
  '39': ['Italy', 'IT'],
  '49': ['Germany', 'DE'],
  '31': ['Netherlands', 'NL'],
  '32': ['Belgium', 'BE'],
  '41': ['Switzerland', 'CH'],
  '43': ['Austria', 'AT'],
  '45': ['Denmark', 'DK'],
  '46': ['Sweden', 'SE'],
  '47': ['Norway', 'NO'],
  '48': ['Poland', 'PL'],
  '30': ['Greece', 'GR'],
  '36': ['Hungary', 'HU'],
  '40': ['Romania', 'RO'],
  '351': ['Portugal', 'PT'],
  '353': ['Ireland', 'IE'],
  '358': ['Finland', 'FI'],
  '359': ['Bulgaria', 'BG'],
  '370': ['Lithuania', 'LT'],
  '371': ['Latvia', 'LV'],
  '372': ['Estonia', 'EE'],
  '381': ['Serbia', 'RS'],
  '385': ['Croatia', 'HR'],
  '420': ['Czechia', 'CZ'],
  '421': ['Slovakia', 'SK'],
  '20': ['Egypt', 'EG'],
  '211': ['South Sudan', 'SS'],
  '212': ['Morocco', 'MA'],
  '213': ['Algeria', 'DZ'],
  '216': ['Tunisia', 'TN'],
  '218': ['Libya', 'LY'],
  '220': ['Gambia', 'GM'],
  '221': ['Senegal', 'SN'],
  '222': ['Mauritania', 'MR'],
  '223': ['Mali', 'ML'],
  '224': ['Guinea', 'GN'],
  '225': ['Ivory Coast', 'CI'],
  '226': ['Burkina Faso', 'BF'],
  '227': ['Niger', 'NE'],
  '228': ['Togo', 'TG'],
  '229': ['Benin', 'BJ'],
  '230': ['Mauritius', 'MU'],
  '231': ['Liberia', 'LR'],
  '232': ['Sierra Leone', 'SL'],
  '233': ['Ghana', 'GH'],
  '234': ['Nigeria', 'NG'],
  '235': ['Chad', 'TD'],
  '236': ['Central African Rep.', 'CF'],
  '237': ['Cameroon', 'CM'],
  '238': ['Cape Verde', 'CV'],
  '240': ['Equatorial Guinea', 'GQ'],
  '241': ['Gabon', 'GA'],
  '242': ['Congo', 'CG'],
  '243': ['DR Congo', 'CD'],
  '244': ['Angola', 'AO'],
  '245': ['Guinea-Bissau', 'GW'],
  '248': ['Seychelles', 'SC'],
  '249': ['Sudan', 'SD'],
  '250': ['Rwanda', 'RW'],
  '251': ['Ethiopia', 'ET'],
  '252': ['Somalia', 'SO'],
  '253': ['Djibouti', 'DJ'],
  '254': ['Kenya', 'KE'],
  '255': ['Tanzania', 'TZ'],
  '256': ['Uganda', 'UG'],
  '257': ['Burundi', 'BI'],
  '258': ['Mozambique', 'MZ'],
  '260': ['Zambia', 'ZM'],
  '261': ['Madagascar', 'MG'],
  '263': ['Zimbabwe', 'ZW'],
  '264': ['Namibia', 'NA'],
  '265': ['Malawi', 'MW'],
  '266': ['Lesotho', 'LS'],
  '267': ['Botswana', 'BW'],
  '268': ['Eswatini', 'SZ'],
  '269': ['Comoros', 'KM'],
  '27': ['South Africa', 'ZA'],
  '291': ['Eritrea', 'ER'],
  '51': ['Peru', 'PE'],
  '52': ['Mexico', 'MX'],
  '53': ['Cuba', 'CU'],
  '54': ['Argentina', 'AR'],
  '55': ['Brazil', 'BR'],
  '56': ['Chile', 'CL'],
  '57': ['Colombia', 'CO'],
  '58': ['Venezuela', 'VE'],
  '502': ['Guatemala', 'GT'],
  '503': ['El Salvador', 'SV'],
  '504': ['Honduras', 'HN'],
  '505': ['Nicaragua', 'NI'],
  '506': ['Costa Rica', 'CR'],
  '507': ['Panama', 'PA'],
  '591': ['Bolivia', 'BO'],
  '593': ['Ecuador', 'EC'],
  '595': ['Paraguay', 'PY'],
  '598': ['Uruguay', 'UY'],
};

const COUNTRY_NAME_TO_ISO = {
  uk: 'GB',
  'united kingdom': 'GB',
  'great britain': 'GB',
  england: 'GB',
  usa: 'US',
  'united states': 'US',
  'united states of america': 'US',
  uae: 'AE',
  'united arab emirates': 'AE',
  "cote d'ivoire": 'CI',
  'cote divoire': 'CI',
  'ivory coast': 'CI',
  'dr congo': 'CD',
  'democratic republic of the congo': 'CD',
  'republic of the congo': 'CG',
  'central african republic': 'CF',
  'south korea': 'KR',
  'korea': 'KR',
  'czech republic': 'CZ',
  czechia: 'CZ',
  'russian federation': 'RU',
  vietnam: 'VN',
  'viet nam': 'VN',
  laos: 'LA',
  tanzania: 'TZ',
  'united republic of tanzania': 'TZ',
  iran: 'IR',
  syria: 'SY',
  moldova: 'MD',
  bolivia: 'BO',
  venezuela: 'VE',
  palestine: 'PS',
  eswatini: 'SZ',
  swaziland: 'SZ',
};

for (const [name, iso] of Object.values(COUNTRY_MAP)) {
  const k = String(name || '').toLowerCase().trim();
  if (k && iso && !(k in COUNTRY_NAME_TO_ISO)) {
    COUNTRY_NAME_TO_ISO[k] = iso;
  }
}

function countryNameToIso(name) {
  const clean = String(name || '').toLowerCase().replace(/[^a-z0-9\s']/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (COUNTRY_NAME_TO_ISO[clean]) return COUNTRY_NAME_TO_ISO[clean];
  for (const [k, iso] of Object.entries(COUNTRY_NAME_TO_ISO)) {
    if (clean.includes(k) && k.length >= 4) return iso;
  }
  return '';
}

function getCountryInfo(cleanNum) {
  const s = String(cleanNum || '').replace(/\D/g, '');
  if (s.startsWith('76') || s.startsWith('77')) return ['Kazakhstan', 'KZ'];
  for (const len of [3, 2, 1]) {
    const p = s.slice(0, len);
    if (COUNTRY_MAP[p]) return COUNTRY_MAP[p];
  }
  return ['Unknown', '??'];
}

function isoToFlag(iso) {
  const code = String(iso || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return '🌐';
  return String.fromCodePoint(
    0x1f1e6 + (code.charCodeAt(0) - 65),
    0x1f1e6 + (code.charCodeAt(1) - 65)
  );
}

const CC_INFO = {
  '880': [10, '0'], '91': [10, '0'], '92': [10, '0'], '93': [9, '0'],
  '94': [9, '0'], '977': [10, '0'], '975': [8, ''], '960': [7, ''], '1': [10, '1'],
  '44': [10, '0'], '61': [9, '0'], '64': [9, '0'], '62': [10, '0'], '60': [9, '0'],
  '65': [8, ''], '66': [9, '0'], '84': [9, '0'], '63': [10, '0'],
  '81': [10, '0'], '82': [10, '0'], '86': [11, '0'], '95': [9, '0'],
  '852': [8, ''], '886': [9, '0'], '855': [9, '0'], '856': [10, '0'],
  '971': [9, '0'], '966': [9, '0'], '974': [8, ''], '965': [8, ''],
  '968': [8, ''], '973': [8, ''], '967': [9, '0'], '970': [9, '0'],
  '964': [10, '0'], '963': [9, '0'], '962': [9, '0'], '961': [8, '0'],
  '976': [8, ''], '992': [9, ''], '993': [8, ''], '994': [9, '0'],
  '995': [9, '0'], '996': [9, '0'], '998': [9, ''],
  '20': [10, '0'], '211': [9, '0'], '234': [10, '0'], '254': [9, '0'],
  '255': [9, '0'], '256': [9, '0'], '251': [9, '0'], '250': [9, '0'],
  '252': [8, '0'], '253': [8, ''], '257': [8, ''], '258': [9, '0'],
  '27': [9, '0'], '233': [9, '0'], '237': [9, ''], '242': [9, ''],
  '243': [9, '0'], '260': [9, '0'], '261': [9, '0'], '263': [9, '0'],
  '264': [9, '0'], '265': [9, '0'], '267': [8, ''], '249': [9, '0'],
  '244': [9, '0'], '212': [9, '0'], '213': [9, '0'], '216': [8, ''],
  '218': [9, '0'], '221': [9, ''], '223': [8, ''], '224': [9, ''],
  '225': [10, ''], '226': [8, ''], '227': [8, ''], '228': [8, ''],
  '229': [8, ''], '230': [8, ''], '231': [8, '0'], '232': [8, '0'],
  '235': [8, ''], '220': [7, ''], '222': [8, ''], '90': [10, '0'],
  '98': [10, '0'], '7': [10, '8'], '380': [9, '0'], '375': [9, '0'],
  '374': [8, '0'], '373': [8, '0'], '30': [10, ''], '31': [9, '0'],
  '32': [9, '0'], '33': [9, '0'], '34': [9, ''], '36': [9, '0'],
  '39': [10, ''], '40': [9, '0'], '41': [9, '0'], '43': [10, '0'],
  '45': [8, ''], '46': [9, '0'], '47': [8, ''], '48': [9, ''],
  '49': [10, '0'], '351': [9, ''], '353': [9, '0'], '358': [9, '0'],
  '359': [9, '0'], '420': [9, ''], '51': [9, ''], '52': [10, ''],
  '53': [8, ''], '54': [10, '0'], '55': [11, '0'], '56': [9, ''],
  '57': [10, '0'], '58': [10, '0'], '502': [8, ''], '503': [8, ''],
  '504': [8, ''], '505': [8, ''], '506': [8, ''], '507': [8, ''],
  '591': [8, ''], '593': [9, '0'], '595': [9, '0'], '598': [8, '0'],
};

const FIRST_NAMES_POOL = [
  'Arafat', 'Rakib', 'Sabbir', 'Nayeem', 'Rifat', 'Tanvir', 'Shakib',
  'Sajid', 'Nahid', 'Rasel', 'Sohel', 'Hasan', 'Fahim', 'Arman', 'Jahid',
  'Miraj', 'Rony', 'Sifat', 'Akash', 'Bappy', 'Anik', 'Ayon', 'Tuhin',
  'Sagar', 'Riad', 'Sohan', 'Imran', 'Foysal', 'Mahin', 'Sajib', 'Rahim',
  'Karim', 'Naim', 'Rayhan', 'Jubayer', 'Tahmid', 'Aditto', 'Ridoy',
  'Shanto', 'Rana', 'David', 'John', 'Michael', 'Daniel', 'Kevin',
  'Rayan', 'Adam', 'Liam', 'Noah', 'Ethan', 'Sami', 'Ali', 'Omar',
  'Yusuf', 'Bilal', 'Hamza', 'Ibrahim', 'Zayan', 'Rehan', 'Aayan',
  'Juma', 'Baraka', 'Amani', 'Hassan', 'Kelvin', 'Samuel', 'Joseph', 'Musa',
];
const FIRST_F = [
  'Sadia', 'Nusrat', 'Tasnim', 'Mim', 'Rima', 'Sumaiya', 'Farhana',
  'Jannat', 'Ayesha', 'Sanjida', 'Mitu', 'Popy', 'Shorna', 'Laboni',
  'Tania', 'Sraboni', 'Nipa', 'Anika', 'Munia', 'Joya', 'Amina', 'Fatuma',
  'Neema', 'Rehema', 'Zainab', 'Halima', 'Mariam', 'Grace', 'Sarah', 'Hannah',
];
const LAST_N = [
  'Hossain', 'Ahmed', 'Khan', 'Islam', 'Rahman', 'Sarker', 'Mia', 'Ali',
  'Sheikh', 'Chowdhury', 'Talukder', 'Molla', 'Howlader', 'Sikder',
  'Uddin', 'Akter', 'Sultana', 'Begum', 'Rana', 'Roy', 'Das', 'Dey',
  'Paul', 'Biswas', 'Kumar', 'Sharma', 'Patel', 'Singh', 'Mahmud',
  'Mwangi', 'Juma', 'Bakari', 'Mohamed', 'Omari', 'Hamisi', 'Kassim', 'Salim',
];

const REGION_FIRST_NAMES = {
  '255': ['Juma', 'Baraka', 'Amani', 'Hassan', 'Bakari', 'Salim', 'Kassim', 'Hamisi', 'Omari', 'Rajabu', 'Neema', 'Amina', 'Fatuma', 'Halima', 'Rehema', 'Zainab', 'Grace', 'Kelvin'],
  '254': ['Brian', 'Kevin', 'Dennis', 'Samuel', 'David', 'Faith', 'Mercy', 'Grace', 'Esther', 'Collins', 'Victor', 'Amani'],
  '256': ['Ivan', 'Ronald', 'Moses', 'Denis', 'Patrick', 'Sarah', 'Grace', 'Prossy', 'Ritah', 'Brian'],
  '234': ['Chinedu', 'Emeka', 'Tunde', 'Sadiq', 'Ibrahim', 'Amina', 'Zainab', 'Blessing', 'Femi', 'Kola', 'Samuel'],
  '233': ['Kwame', 'Kofi', 'Yaw', 'Kojo', 'Samuel', 'Abena', 'Akosua', 'Ama', 'Esi', 'Daniel'],
  '225': ['Kouassi', 'Koffi', 'Yao', 'Moussa', 'Ibrahim', 'Awa', 'Fatoumata', 'Mariam', 'Aminata', 'Adama'],
  '221': ['Mamadou', 'Ibrahima', 'Ousmane', 'Cheikh', 'Moussa', 'Awa', 'Fatou', 'Aminata', 'Mariama'],
  '237': ['Jean', 'Paul', 'Samuel', 'franck', 'Eric', 'Nadine', 'Marie', 'Christelle', 'Alain'],
  '212': ['Youssef', 'Amine', 'Mehdi', 'Karim', 'Omar', 'Salma', 'Fatima', 'Khadija', 'Nadia'],
  '213': ['Yacine', 'Amine', 'Karim', 'Sofiane', 'Mehdi', 'Meriem', 'Yasmine', 'Sarah', 'Nour'],
  '20': ['Ahmed', 'Mohamed', 'Mahmoud', 'Omar', 'Youssef', 'Mostafa', 'Nour', 'Mariam', 'Salma', 'Sara'],
  '880': ['Arafat', 'Rakib', 'Sabbir', 'Nayeem', 'Rifat', 'Tanvir', 'Shakib', 'Sajid', 'Nahid', 'Rasel', 'Hasan', 'Fahim', 'Jahid', 'Nusrat', 'Sadia', 'Tasnim', 'Farhana', 'Jannat'],
  '91': ['Aarav', 'Rohan', 'Vikram', 'Rahul', 'Aditya', 'Arjun', 'Ananya', 'Priya', 'Neha', 'Karan', 'Amit'],
  '92': ['Hamza', 'Bilal', 'Usman', 'Zain', 'Saad', 'Ayesha', 'Fatima', 'Hira', 'Ali', 'Umar'],
  '62': ['Budi', 'Rizky', 'Fajar', 'Dimas', 'Putra', 'Siti', 'Dewi', 'Nisa', 'Andi', 'Bagus'],
  '60': ['Aiman', 'Hakim', 'Danish', 'Faris', 'Hafiz', 'Nurul', 'Aisyah', 'Siti', 'amir'],
  '63': ['John', 'Mark', 'Carlo', 'Paolo', 'Joshua', 'Maria', 'Angela', 'Bea', 'Camille'],
  '84': ['Minh', 'Anh', 'Huy', 'Duc', 'Tuan', 'Linh', 'Trang', 'Huong', 'Thao', 'Nam'],
  '66': ['Somchai', 'Nattapong', 'Kittisak', 'Thanakorn', 'Ploy', 'Pim', 'Nok', 'May'],
  '90': ['Emre', 'Mehmet', 'Ahmet', 'Can', 'Burak', 'Elif', 'Zeynep', 'Merve', 'Yusuf'],
  '966': ['Abdullah', 'Faisal', 'Khalid', 'Salman', 'Omar', 'Noura', 'Sara', 'Reem', 'Fahad'],
  '1': ['Liam', 'Noah', 'Ethan', 'Lucas', 'Mason', 'Emma', 'Olivia', 'Ava', 'Sophia', 'Daniel'],
  '44': ['Oliver', 'George', 'Harry', 'Jack', 'Charlie', 'Amelia', 'Isla', 'Ava', 'Mia', 'Emily'],
  '33': ['Lucas', 'Hugo', 'Louis', 'Nathan', 'Leo', 'Emma', 'Chloe', 'Camille', 'Lea'],
  '49': ['Lukas', 'Jonas', 'Felix', 'Maximilian', 'Paul', 'Anna', 'Lena', 'Mia', 'Hannah'],
  '34': ['Mateo', 'Lucas', 'Hugo', 'Daniel', 'Pablo', 'Lucia', 'Sofia', 'Paula', 'Maria'],
  '55': ['Gabriel', 'Lucas', 'Matheus', 'Pedro', 'Rafael', 'Julia', 'Mariana', 'Beatriz', 'Camila'],
};
const REGION_LAST_NAMES = {
  '255': ['Juma', 'Bakari', 'Omari', 'Hamisi', 'Kassim', 'Salim', 'Mohamed', 'Hassan', 'Mushi', 'Massawe', 'Ally', 'Rajabu', 'Rashid'],
  '254': ['Mwangi', 'Kamau', 'Ochieng', 'Otieno', 'Njoroge', 'Wanjiku', 'Kiprop', 'Mutua'],
  '256': ['Kato', 'Okello', 'Ssempijja', 'Mukasa', 'Byaruhanga', 'Namukasa', 'Ouma'],
  '234': ['Okafor', 'Adeyemi', 'Babatunde', 'Ibrahim', 'Musa', 'Balogun', 'Chukwu', 'Sani'],
  '233': ['Mensah', 'Boateng', 'Owusu', 'Appiah', 'Osei', 'Agyemang', 'Asante'],
  '225': ['Kouame', 'Kone', 'Coulibaly', 'Traore', 'Diallo', 'Bamba', 'Toure', 'Yao'],
  '221': ['Diop', 'Ndiaye', 'Fall', 'Faye', 'Diallo', 'Ba', 'Sow', 'Gueye'],
  '237': ['Nkono', 'Tchatchoua', 'Mbarga', 'Fouda', 'Ndi', 'Bikoi', 'Kamga'],
  '212': ['El Amrani', 'Bennani', 'Tazi', 'Idrissi', 'Chraibi', 'Alaoui'],
  '213': ['Benali', 'Mansouri', 'Khelifi', 'Brahimi', 'Ziani', 'Boudiaf'],
  '20': ['Hassan', 'Ibrahim', 'Mohamed', 'Ali', 'Mahmoud', 'El-Sayed', 'Mansour'],
  '880': ['Hossain', 'Ahmed', 'Khan', 'Islam', 'Rahman', 'Sarker', 'Mia', 'Sheikh', 'Chowdhury', 'Talukder', 'Molla', 'Biswas', 'Mahmud'],
  '91': ['Sharma', 'Patel', 'Singh', 'Kumar', 'Verma', 'Gupta', 'Roy', 'Das', 'Nair', 'Reddy'],
  '92': ['Khan', 'Ahmed', 'Malik', 'Sheikh', 'Qureshi', 'Raza', 'Siddiqui', 'Ali'],
  '62': ['Saputra', 'Pratama', 'Wijaya', 'Santoso', 'Hidayat', 'Putri', 'Lestari'],
  '60': ['Ahmad', 'Abdullah', 'Rahman', 'Ismail', 'Hassan', 'Zainal', 'Ibrahim'],
  '63': ['Santos', 'Reyes', 'Cruz', 'Bautista', 'Garcia', 'Mendoza', 'Torres'],
  '84': ['Nguyen', 'Tran', 'Le', 'Pham', 'Hoang', 'Vu', 'Dang', 'Bui'],
  '90': ['Yilmaz', 'Kaya', 'Demir', 'Sahin', 'Celik', 'Yildiz', 'Ozturk'],
  '44': ['Smith', 'Jones', 'Taylor', 'Brown', 'Williams', 'Wilson', 'Davies'],
  '1': ['Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Miller', 'Davis'],
  '33': ['Martin', 'Bernard', 'Thomas', 'Petit', 'Robert', 'Richard', 'Durand'],
  '49': ['Muller', 'Schmidt', 'Schneider', 'Fischer', 'Weber', 'Meyer', 'Wagner'],
  '34': ['Garcia', 'Martinez', 'Lopez', 'Sanchez', 'Gonzalez', 'Rodriguez'],
  '55': ['Silva', 'Santos', 'Oliveira', 'Souza', 'Pereira', 'Costa', 'Rodrigues'],
};

const ANDROID_DEVICES = [
  ['SM-A035F', 'samsung', 'a03', '12'], ['SM-A045F', 'samsung', 'a04s', '12'],
  ['SM-A055F', 'samsung', 'a05', '13'], ['SM-A065F', 'samsung', 'a06', '14'],
  ['SM-A125F', 'samsung', 'a12', '11'], ['SM-A135F', 'samsung', 'a13', '12'],
  ['SM-A145F', 'samsung', 'a14', '13'], ['SM-A155F', 'samsung', 'a15', '14'],
  ['SM-A235F', 'samsung', 'a23', '12'], ['SM-A245F', 'samsung', 'a24', '13'],
  ['SM-A336E', 'samsung', 'a33', '12'], ['SM-A346E', 'samsung', 'a34', '13'],
  ['SM-A525F', 'samsung', 'a52', '11'], ['SM-A536E', 'samsung', 'a53', '12'],
  ['SM-A546E', 'samsung', 'a54', '13'], ['SM-A556E', 'samsung', 'a55', '14'],
  ['SM-G991B', 'samsung', 'o1s', '11'], ['SM-S901E', 'samsung', 'r0s', '12'],
  ['SM-S911B', 'samsung', 'dm1q', '13'], ['SM-S921B', 'samsung', 'e1q', '14'],
  ['SM-M135F', 'samsung', 'm13', '12'], ['SM-M146B', 'samsung', 'm14', '13'],
  ['SM-M336B', 'samsung', 'm33', '12'], ['SM-M546B', 'samsung', 'm54', '13'],
  ['M2101K6G', 'Xiaomi', 'sweet', '11'], ['2201117TG', 'Xiaomi', 'spes', '12'],
  ['22021211RG', 'Xiaomi', 'fog', '12'], ['23021RAAEG', 'Xiaomi', 'topaz', '13'],
  ['23106RN0DA', 'Xiaomi', 'gale', '13'], ['Redmi Note 11', 'Xiaomi', 'spes', '11'],
  ['Redmi Note 12', 'Xiaomi', 'tapas', '13'], ['Redmi Note 13', 'Xiaomi', 'sapphire', '13'],
  ['Redmi 12C', 'Xiaomi', 'earth', '12'], ['Redmi 13C', 'Xiaomi', 'gale', '13'],
  ['POCO M5', 'Xiaomi', 'rock', '12'], ['POCO X5 Pro', 'Xiaomi', 'redwood', '12'],
  ['CPH2339', 'OPPO', 'A17', '12'], ['CPH2461', 'OPPO', 'A58', '13'],
  ['CPH2487', 'OPPO', 'A78', '13'], ['CPH2525', 'OPPO', 'A18', '13'],
  ['V2146', 'vivo', 'PD2176', '12'], ['V2225', 'vivo', 'PD2233', '13'],
  ['V2302', 'vivo', 'PD2310', '14'], ['RMX3491', 'realme', 'RMX3491', '12'],
  ['RMX3624', 'realme', 'RMX3624', '13'], ['RMX3760', 'realme', 'RMX3760', '14'],
  ['Infinix X6815', 'Infinix', 'X6815', '12'], ['Infinix X6827', 'Infinix', 'X6827', '13'],
  ['Infinix X6850', 'Infinix', 'X6850', '14'], ['TECNO KJ5', 'TECNO', 'KJ5', '13'],
  ['TECNO KL6', 'TECNO', 'KL6', '13'], ['TECNO KM6', 'TECNO', 'KM6', '14'],
  ['CPH2447', 'OnePlus', 'OP5559L1', '13'], ['CPH2551', 'OnePlus', 'OP5755L1', '14'],
  ['Pixel 6a', 'Google', 'bluejay', '12'], ['Pixel 7', 'Google', 'panther', '13'],
  ['Pixel 8', 'Google', 'shiba', '14'], ['moto g(84)', 'motorola', 'maui', '13'],
  ['Nokia G42', 'HMD Global', 'G42', '13'], ['CRT-NX1', 'HONOR', 'CRT-NX1', '12'],
];

const SCREEN_PROFILES = [
  [360, 640, 2.0], [360, 780, 2.0], [360, 800, 2.0],
  [393, 851, 2.75], [412, 846, 2.625], [412, 915, 2.625],
  [414, 896, 3.0], [428, 926, 3.0], [720, 1560, 2.0],
  [1080, 2340, 2.75], [1080, 2400, 2.75], [1080, 2412, 3.0],
];

const CC_LOCALE_HINTS = {
  '880': { tz: ['Asia/Dhaka', 6], langs: ['en-US,en;q=0.9', 'en-GB,en;q=0.9'] },
  '91': { tz: ['Asia/Kolkata', 5.5], langs: ['en-IN,en;q=0.9', 'en-US,en;q=0.9'] },
  '92': { tz: ['Asia/Karachi', 5], langs: ['en-US,en;q=0.9', 'en-GB,en;q=0.9'] },
  '94': { tz: ['Asia/Colombo', 5.5], langs: ['en-GB,en;q=0.9', 'en-US,en;q=0.9'] },
  '977': { tz: ['Asia/Kathmandu', 5.75], langs: ['en-US,en;q=0.9'] },
  '95': { tz: ['Asia/Yangon', 6.5], langs: ['en-US,en;q=0.9'] },
  '255': { tz: ['Africa/Dar_es_Salaam', 3], langs: ['en-GB,en;q=0.9', 'en-US,en;q=0.9'] },
  '254': { tz: ['Africa/Nairobi', 3], langs: ['en-GB,en;q=0.9', 'en-US,en;q=0.9'] },
  '256': { tz: ['Africa/Kampala', 3], langs: ['en-GB,en;q=0.9', 'en-US,en;q=0.9'] },
  '250': { tz: ['Africa/Kigali', 2], langs: ['en-GB,en;q=0.9', 'fr-FR,fr;q=0.8,en;q=0.7'] },
  '251': { tz: ['Africa/Addis_Ababa', 3], langs: ['en-US,en;q=0.9'] },
  '234': { tz: ['Africa/Lagos', 1], langs: ['en-GB,en;q=0.9', 'en-US,en;q=0.9'] },
  '233': { tz: ['Africa/Accra', 0], langs: ['en-GB,en;q=0.9', 'en-US,en;q=0.9'] },
  '225': { tz: ['Africa/Abidjan', 0], langs: ['fr-FR,fr;q=0.9,en;q=0.8', 'en-US,en;q=0.9'] },
  '221': { tz: ['Africa/Dakar', 0], langs: ['fr-FR,fr;q=0.9,en;q=0.8'] },
  '237': { tz: ['Africa/Douala', 1], langs: ['fr-FR,fr;q=0.9,en;q=0.8'] },
  '212': { tz: ['Africa/Casablanca', 1], langs: ['fr-FR,fr;q=0.9,en;q=0.8'] },
  '213': { tz: ['Africa/Algiers', 1], langs: ['fr-FR,fr;q=0.9,en;q=0.8'] },
  '216': { tz: ['Africa/Tunis', 1], langs: ['fr-FR,fr;q=0.9,en;q=0.8'] },
  '27': { tz: ['Africa/Johannesburg', 2], langs: ['en-ZA,en;q=0.9', 'en-GB,en;q=0.9'] },
  '20': { tz: ['Africa/Cairo', 2], langs: ['en-US,en;q=0.9', 'en-GB,en;q=0.9'] },
  '62': { tz: ['Asia/Jakarta', 7], langs: ['en-US,en;q=0.9', 'id-ID,id;q=0.9,en;q=0.8'] },
  '60': { tz: ['Asia/Kuala_Lumpur', 8], langs: ['en-MY,en;q=0.9', 'en-US,en;q=0.9'] },
  '65': { tz: ['Asia/Singapore', 8], langs: ['en-SG,en;q=0.9', 'en-US,en;q=0.9'] },
  '63': { tz: ['Asia/Manila', 8], langs: ['en-PH,en;q=0.9', 'en-US,en;q=0.9'] },
  '84': { tz: ['Asia/Ho_Chi_Minh', 7], langs: ['en-US,en;q=0.9', 'en-GB,en;q=0.9'] },
  '66': { tz: ['Asia/Bangkok', 7], langs: ['en-US,en;q=0.9', 'en-GB,en;q=0.9'] },
  '855': { tz: ['Asia/Phnom_Penh', 7], langs: ['en-US,en;q=0.9'] },
  '90': { tz: ['Europe/Istanbul', 3], langs: ['tr-TR,tr;q=0.9,en;q=0.8', 'en-US,en;q=0.9'] },
  '966': { tz: ['Asia/Riyadh', 3], langs: ['en-US,en;q=0.9', 'en-GB,en;q=0.9'] },
  '971': { tz: ['Asia/Dubai', 4], langs: ['en-AE,en;q=0.9', 'en-US,en;q=0.9'] },
  '44': { tz: ['Europe/London', 0], langs: ['en-GB,en;q=0.9'] },
  '33': { tz: ['Europe/Paris', 1], langs: ['fr-FR,fr;q=0.9,en;q=0.8', 'en-GB,en;q=0.9'] },
  '49': { tz: ['Europe/Berlin', 1], langs: ['de-DE,de;q=0.9,en;q=0.8', 'en-US,en;q=0.9'] },
  '34': { tz: ['Europe/Madrid', 1], langs: ['es-ES,es;q=0.9,en;q=0.8', 'en-US,en;q=0.9'] },
  '39': { tz: ['Europe/Rome', 1], langs: ['it-IT,it;q=0.9,en;q=0.8', 'en-US,en;q=0.9'] },
  '48': { tz: ['Europe/Warsaw', 1], langs: ['pl-PL,pl;q=0.9,en;q=0.8', 'en-GB,en;q=0.9'] },
  '31': { tz: ['Europe/Amsterdam', 1], langs: ['nl-NL,nl;q=0.9,en;q=0.8', 'en-GB,en;q=0.9'] },
  '380': { tz: ['Europe/Kyiv', 2], langs: ['uk-UA,uk;q=0.9,en;q=0.8', 'en-US,en;q=0.9'] },
  '7': { tz: ['Europe/Moscow', 3], langs: ['ru-RU,ru;q=0.9,en;q=0.8', 'en-US,en;q=0.9'] },
  '55': { tz: ['America/Sao_Paulo', -3], langs: ['pt-BR,pt;q=0.9,en;q=0.8', 'en-US,en;q=0.9'] },
  '52': { tz: ['America/Mexico_City', -6], langs: ['es-MX,es;q=0.9,en;q=0.8', 'en-US,en;q=0.9'] },
  '57': { tz: ['America/Bogota', -5], langs: ['es-CO,es;q=0.9,en;q=0.8', 'en-US,en;q=0.9'] },
  '61': { tz: ['Australia/Sydney', 10], langs: ['en-AU,en;q=0.9'] },
  '1': { tz: ['America/New_York', -5], langs: ['en-US,en;q=0.9'] },
};

const TIMEZONES = [
  ['Asia/Dhaka', 6], ['Asia/Kolkata', 5.5], ['Asia/Karachi', 5],
  ['Asia/Jakarta', 7], ['Asia/Kuala_Lumpur', 8], ['Asia/Manila', 8],
  ['Asia/Bangkok', 7], ['Africa/Lagos', 1], ['Africa/Cairo', 2],
  ['Africa/Nairobi', 3], ['Africa/Dar_es_Salaam', 3], ['Europe/London', 0],
  ['America/New_York', -5],
];

const LANGUAGES = [
  'en-US,en;q=0.9', 'en-GB,en;q=0.9', 'en-IN,en;q=0.9', 'en-PH,en;q=0.9',
];

const ANDROID_VERSIONS = ['10', '11', '12', '13', '14', '15'];
const CHROME_MAJOR_VERSIONS = [125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142];
const BUILD_IDS = ['TP1A', 'TKQ1', 'SQ3A', 'TQ3A', 'UP1A', 'SP1A', 'RP1A', 'RKQ1', 'SKQ1'];
const WEBGL_RENDERERS = [
  ['Adreno (TM) 650', 'Qualcomm'], ['Adreno (TM) 660', 'Qualcomm'],
  ['Adreno (TM) 730', 'Qualcomm'], ['Adreno (TM) 740', 'Qualcomm'],
  ['Mali-G76', 'ARM'], ['Mali-G77', 'ARM'], ['Mali-G78', 'ARM'],
  ['Mali-G710', 'ARM'], ['Mali-G715', 'ARM'],
];

const pickRand = (arr) => arr[Math.floor(Math.random() * arr.length)];
const randInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

function buildFingerprint(cc = '') {
  const [model, brand, _buildDev, devAndroid] = pickRand(ANDROID_DEVICES);
  const androidVer = devAndroid || pickRand(ANDROID_VERSIONS);
  const chromeMajor = pickRand(CHROME_MAJOR_VERSIONS);
  const chromeBuild = randInt(5800, 7100);
  const chromePatch = randInt(40, 210);
  const chromeFull = `${chromeMajor}.0.${chromeBuild}.${chromePatch}`;
  const buildId = `${pickRand(BUILD_IDS)}.${randInt(100000, 990000)}.${String(randInt(1, 99)).padStart(3, '0')}`;

  const ua =
    `Mozilla/5.0 (Linux; Android ${androidVer}; ${model} Build/${buildId}; wv) ` +
    `AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 ` +
    `Chrome/${chromeFull} Mobile Safari/537.36`;

  const [sw, sh, dpr] = pickRand(SCREEN_PROFILES);
  const hint = CC_LOCALE_HINTS[String(cc || '').replace(/\D/g, '')];
  const [tzIana, tzOffset] = hint ? hint.tz : pickRand(TIMEZONES);
  const langHeader = hint ? pickRand(hint.langs) : pickRand(LANGUAGES);
  const [glVendor, glVendorFull] = pickRand(WEBGL_RENDERERS);

  const pringer = crypto
    .createHash('sha256')
    .update(`${model}-${sw}x${sh}-${glVendor}-${chromeFull}`)
    .digest('hex')
    .slice(0, 32);

  const navHeaders = {
    'User-Agent': ua,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
    'Accept-Language': langHeader,
    'sec-ch-ua': `"Chromium";v="${chromeMajor}", "Not(A:Brand";v="24", "Android WebView";v="${chromeMajor}"`,
    'sec-ch-ua-mobile': '?1',
    'sec-ch-ua-model': `"${model}"`,
    'sec-ch-ua-platform': '"Android"',
    'sec-ch-ua-platform-version': `"${androidVer}.0.0"`,
    'sec-ch-prefers-color-scheme': Math.random() < 0.5 ? 'light' : 'dark',
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-dest': 'document',
    'sec-fetch-user': '?1',
    'upgrade-insecure-requests': '1',
    dnt: '1',
    priority: 'u=0, i',
  };

  const xhrHeaders = {
    'User-Agent': ua,
    Accept: '*/*',
    'Accept-Language': langHeader,
    'sec-ch-ua': navHeaders['sec-ch-ua'],
    'sec-ch-ua-mobile': '?1',
    'sec-ch-ua-model': `"${model}"`,
    'sec-ch-ua-platform': '"Android"',
    'sec-ch-ua-platform-version': `"${androidVer}.0.0"`,
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'cors',
    'sec-fetch-dest': 'empty',
    dnt: '1',
    priority: 'u=1, i',
  };

  return {
    model,
    brand,
    buildId,
    androidVer,
    chromeMajor: String(chromeMajor),
    chromeFull,
    ua,
    sw,
    sh,
    dpr,
    timezone: tzIana,
    tzOffset,
    langHeader,
    glVendor,
    glVendorFull,
    pringer,
    headers: navHeaders,
    xhrHeaders,
  };
}

const HBX_HARDWARE_VENDORS = [
  'Google Inc. (NVIDIA)',
  'Intel Inc.',
  'AMD',
  'Apple Inc.',
];

const HBX_RESOLUTIONS = [
  '1280x800',
  '1366x768',
  '1440x900',
  '1536x864',
  '1920x1080',
  '2560x1440',
];

const HBX_ADVANCED_BROWSER_PROFILES = [
  {
    id: 'android_wv_155',
    label: 'Android WebView 155',
    platform: '"Android"',
    mobile: '?1',
    ua: 'Mozilla/5.0 (Linux; Android 13; SM-A546E Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/155.0.6900.88 Mobile Safari/537.36',
    secChUa: '"Android WebView";v="155", "Chromium";v="155", "Not(A:Brand";v="24"',
    chromeMajor: '155',
  },
  {
    id: 'android_pixel7_148',
    label: 'Android 13 Pixel 7 Chrome 148',
    platform: '"Android"',
    mobile: '?1',
    ua: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Mobile Safari/537.36',
    secChUa: '"Chromium";v="148", "Google Chrome";v="148", "Not(A:Brand";v="24"',
    chromeMajor: '148',
  },
  {
    id: 'win_chrome_120',
    label: 'Windows Chrome 120',
    platform: '"Windows"',
    mobile: '?0',
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    secChUa: '"Not_A Brand";v="8", "Chromium";v="120", "Google Chrome";v="120"',
    chromeMajor: '120',
  },
  {
    id: 'win_chrome_124',
    label: 'Windows Chrome 124',
    platform: '"Windows"',
    mobile: '?0',
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    secChUa: '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
    chromeMajor: '124',
  },
];

function generateRandomMac() {
  const bytes = Array.from({ length: 6 }, (_, i) => {
    let b = Math.floor(Math.random() * 256);
    if (i === 0) b = (b & 0xfe) | 0x02; // locally administered unicast MAC
    return b.toString(16).padStart(2, '0').toUpperCase();
  });
  return bytes.join(':');
}

function generateHbxHardwareFingerprint(seedExtra = '') {
  const macAddress = generateRandomMac();
  const webglVendor = pickRand(HBX_HARDWARE_VENDORS);
  const screenResolution = pickRand(HBX_RESOLUTIONS);
  const canvasHash = crypto.randomBytes(12).toString('hex');
  const hwFp = crypto
    .createHash('sha256')
    .update(`${macAddress}|${webglVendor}|${screenResolution}|${canvasHash}|${seedExtra}`)
    .digest('hex')
    .slice(0, 32);
  return { macAddress, webglVendor, screenResolution, canvasHash, hwFp };
}

function buildHbxFingerprint(cc = '') {
  const base = buildFingerprint(cc);
  const usePreset = Math.random() < 0.65;
  const prof = usePreset ? pickRand(HBX_ADVANCED_BROWSER_PROFILES) : null;
  const hw = generateHbxHardwareFingerprint(prof ? prof.ua : base.ua);
  if (!prof) {
    return {
      ...base,
      profileLabel: `Android ${base.androidVer} ${base.model}`,
      hwFpObj: hw,
    };
  }
  const navHeaders = {
    ...base.headers,
    'User-Agent': prof.ua,
    'sec-ch-ua': prof.secChUa,
    'sec-ch-ua-mobile': prof.mobile,
    'sec-ch-ua-platform': prof.platform,
  };
  const xhrHeaders = {
    ...base.xhrHeaders,
    'User-Agent': prof.ua,
    'sec-ch-ua': prof.secChUa,
    'sec-ch-ua-mobile': prof.mobile,
    'sec-ch-ua-platform': prof.platform,
  };
  if (prof.mobile === '?0') {
    delete navHeaders['sec-ch-ua-model'];
    delete xhrHeaders['sec-ch-ua-model'];
    navHeaders['sec-ch-ua-platform-version'] = '"10.0.0"';
    xhrHeaders['sec-ch-ua-platform-version'] = '"10.0.0"';
  }
  const pringer = crypto
    .createHash('sha256')
    .update(`${prof.id}-${hw.hwFp}-${hw.macAddress}`)
    .digest('hex')
    .slice(0, 32);
  return {
    ...base,
    ua: prof.ua,
    chromeMajor: prof.chromeMajor,
    pringer,
    headers: navHeaders,
    xhrHeaders,
    profileLabel: prof.label,
    hwFpObj: hw,
  };
}

function humanDelayMs(minMs = 420, maxMs = 1150, longPauseChance = 0.1) {
  const u = Math.max(1e-6, Math.random());
  const v = Math.max(1e-6, Math.random());
  const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  const mean = (minMs + maxMs) / 2;
  const std = (maxMs - minMs) / 4;
  let ms = Math.round(mean + z * std);
  ms = Math.max(minMs, Math.min(maxMs, ms));
  if (Math.random() < longPauseChance) ms += randInt(600, 1400);
  return ms;
}

function generateIdentity(cc = '') {
  const cleanCc = String(cc || '').replace(/\D/g, '');
  const isF = Math.random() < 0.25; // matches bot.py bias towards higher-approval profiles while staying varied
  const rFirsts = REGION_FIRST_NAMES[cleanCc];
  const rLasts = REGION_LAST_NAMES[cleanCc];
  const first = rFirsts
    ? pickRand(rFirsts)
    : isF
    ? pickRand(FIRST_F)
    : pickRand(FIRST_NAMES_POOL);
  let last = rLasts ? pickRand(rLasts) : pickRand(LAST_N);
  if (Math.random() < 0.2) {
    const last2 = rLasts ? pickRand(rLasts) : pickRand(LAST_N);
    if (last2 !== last) last = `${last} ${last2}`;
  }
  const by = randInt(1995, 2005);
  const bm = randInt(1, 12);
  const maxDay = [1, 3, 5, 7, 8, 10, 12].includes(bm)
    ? 31
    : bm === 2
    ? (by % 4 === 0 && (by % 100 !== 0 || by % 400 === 0) ? 29 : 28)
    : 30;
  const bd = randInt(1, maxDay);
  const sex = isF ? '1' : '2';
  return { first, last, name: `${first} ${last}`, by, bm, bd, sex };
}

const CONFIRM_WORDS = [
  'confirmation code', 'enter the code', 'confirm your phone',
  'confirmphone', 'confirmemail', 'sent you a code', 'confirm your number',
  'confirm your mobile', 'enter the 5-digit code', 'code sent to',
];

const WRONG_CODE_WORDS = [
  'incorrect', 'wrong', 'invalid code', "doesn't match",
  "didn't match", 'not valid', 'expired', 'try entering the code again',
];

// Carefully phrased so signup-page "Already have an account?" login link NEVER false-triggers
const ERR_WORDS = [
  ['already registered', 'USED'],
  ['already an account associated', 'USED'],
  ['existing account associated', 'USED'],
  ['already been registered', 'USED'],
  ['already been used', 'USED'],
  ['already taken', 'USED'],
  ['phone number you entered is already', 'USED'],
  ['already has an account', 'USED'],
  ['there is an existing account', 'USED'],
  ['too many', 'LIMIT'],
  ['try again later', 'LIMIT'],
  ['reached the limit', 'LIMIT'],
  ['limit how often', 'LIMIT'],
  ['we limit how often', 'LIMIT'],
  ['temporarily blocked', 'LIMIT'],
  ['限制你在特定期間內', 'LIMIT'],
  ['valid phone', 'BADNUM'],
  ['valid number', 'BADNUM'],
  ['valid mobile', 'BADNUM'],
  ['different number', 'BADNUM'],
  ['please enter a valid', 'BADNUM'],
  ["isn't valid", 'BADNUM'],
  ['invalid number', 'BADNUM'],
  ['not a valid', 'BADNUM'],
  ["couldn't create your account", 'FAIL'],
  ["wasn't created", 'FAIL'],
  ['please choose a password', 'FAIL'],
];

const OTP_FIELDS = ['code', 'sms_code', 'pin', 'approvals_code', 'c', 'n'];
const SKIP_HINTS = ['skip', 'not now', 'not, now', 'later', 'remind me'];

const LITE_UA =
  'Mozilla/5.0 (Linux; Android 13; SM-A546E Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36';
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const COOKIE_ORDER = ['datr', 'sb', 'm_pixel_ratio', 'wd', 'c_user', 'fr', 'xs'];

function orderCookies(jar) {
  const out = {};
  for (const k of COOKIE_ORDER) {
    if (jar && jar[k] !== undefined && jar[k] !== '') out[k] = jar[k];
  }
  for (const [k, v] of Object.entries(jar || {})) {
    if (!COOKIE_ORDER.includes(k) && v !== undefined && v !== '') out[k] = v;
  }
  return out;
}

function formatCookieHeader(jar) {
  return Object.entries(orderCookies(jar))
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function randTok(bytes = 8) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function freshSb() {
  return `${randTok(8)}-${randTok(6)}`;
}

function printerId() {
  return crypto.randomBytes(16).toString('hex');
}

function jazoest(lsd) {
  if (!lsd) return DEFAULT_GQL_JAZOEST;
  let sum = 0;
  for (let i = 0; i < lsd.length; i++) {
    sum += lsd.charCodeAt(i);
  }
  return `2${sum}`;
}

async function sleepAbort(ms, shouldAbort) {
  const end = Date.now() + Math.max(0, ms);
  while (Date.now() < end) {
    if (shouldAbort && shouldAbort()) return false;
    await new Promise((r) => setTimeout(r, Math.min(250, Math.max(10, end - Date.now()))));
  }
  return true;
}

function appendDebugLog(msg) {
  const ts = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const line = `[${ts}] ${msg}`;
  try {
    fs.appendFileSync(FILES.debugLog, line + '\n', 'utf-8');
  } catch {
    // ignore
  }
  return line;
}

async function checkCurlAvailable() {
  return new Promise((resolve) => {
    try {
      const child = spawn('curl', ['--version'], { shell: false });
      const chunks = [];
      child.stdout.on('data', (c) => chunks.push(c));
      child.on('error', () => resolve({ ok: false, version: 'missing' }));
      child.on('close', (code) => {
        const firstLine = Buffer.concat(chunks).toString('utf-8').split(/\r?\n/)[0] || '';
        resolve({ ok: code === 0, version: firstLine.trim() || (code === 0 ? 'ok' : 'missing') });
      });
    } catch {
      resolve({ ok: false, version: 'missing' });
    }
  });
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function csvCell(val) {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

// ----------------------------------------------------------------------------
// 3. Proxy Parsing, Health Scoring, Rotation, Probing & HTTP/2 Curl Transport
// ----------------------------------------------------------------------------
const proxyHealth = new Map();
const dynamicProxyTagBlacklist = new Set();

function randomSessionToken(len = 10) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function proxyHealthKey(proxyUrl) {
  if (!proxyUrl) return '';
  try {
    const u = new URL(proxyUrl);
    if (u.username) {
      const dec = decodeURIComponent(u.username)
        .replace(/([_-](?:ssid|session|sessid|ses|sid|sticky)[_-])[A-Za-z0-9]{1,32}/gi, '$1*')
        .replace(/([_-](?:country|cc|region|cnt)[_-])[a-zA-Z]{2}/gi, '$1*')
        .replace(/(__cr\.)[a-zA-Z]{2}/gi, '$1*')
        .replace(/[_-]city[_-][A-Za-z0-9_]+(?=[_-]|$)/gi, '')
        .replace(/([_-]sst[_-])\d+/gi, '$1*');
      return `${u.protocol}//${dec}@${u.host}`;
    }
    return `${u.protocol}//${u.host}`;
  } catch {
    return String(proxyUrl);
  }
}

const KNOWN_ROTATING_PROXY_HOSTS = [
  'niceproxy', '9proxy', 'iproyal', 'oxylabs', 'brightdata', 'superproxy',
  'lunaproxy', 'smartproxy', 'decodo', 'abcproxy', 'pyproxy', '360proxy',
  'tabproxy', 'piaproxy', 'packetstream', 'soax', 'geonode', 'dataimpulse',
  'proxy-seller', 'proxycheap', 'lightningproxies', 'nodemaven', 'proxyempire',
  'floxy', 'cherryproxy', 'resproxy', 'mobileproxy',
];

function inspectProxyCapabilities(proxyUrl) {
  const out = {
    hasCountryTag: false,
    countryCode: '',
    hasCityTag: false,
    city: '',
    hasSessionTag: false,
    sessionId: '',
    hasSst: false,
    sst: '',
    isNiceProxy: false,
    isRotatingGateway: false,
  };
  if (!proxyUrl) return out;
  try {
    const u = new URL(proxyUrl);
    const hostLow = (u.hostname || '').toLowerCase();
    out.isNiceProxy = hostLow.includes('niceproxy') || hostLow.includes('9proxy');
    const user = decodeURIComponent(u.username || '');
    const mc =
      user.match(/[_-](?:country|cc|region|cnt)[_-]([a-zA-Z]{2})(?=[_-]|$)/i) ||
      user.match(/(?:country|cc|region)[=:]([a-zA-Z]{2})(?=[;&,\-_]|$)/i) ||
      user.match(/__cr\.([a-zA-Z]{2})(?=[._;\-]|$)/i);
    if (mc) {
      out.hasCountryTag = true;
      out.countryCode = mc[1].toUpperCase();
    }
    const mcity = user.match(/[_-]city[_-]([A-Za-z0-9_]+)(?=[_-]|$)/i) || user.match(/city[=:]([A-Za-z0-9_]+)(?=[;&,\-_]|$)/i);
    if (mcity) {
      out.hasCityTag = true;
      out.city = mcity[1];
    }
    const ms =
      user.match(/[_-](?:ssid|session|sessid|ses|sid|sticky)[_-]([A-Za-z0-9]{1,32})(?=[_-]|$)/i) ||
      user.match(/(?:ssid|session|sessid|ses|sid|sticky)[=:]([A-Za-z0-9]{1,32})(?=[;&,\-_]|$)/i);
    if (ms) {
      out.hasSessionTag = true;
      out.sessionId = ms[1];
    }
    const msst = user.match(/[_-]sst[_-](\d+)(?=[_-]|$)/i);
    if (msst) {
      out.hasSst = true;
      out.sst = msst[1];
    }
    out.isRotatingGateway =
      KNOWN_ROTATING_PROXY_HOSTS.some((h) => hostLow.includes(h)) ||
      out.hasCountryTag ||
      out.hasSessionTag ||
      out.hasCityTag ||
      out.hasSst ||
      /([_-](?:zone|state|life|lifetime|res|mobile|asn)[_-]|\{(?:iso|country|ssid|session)\})/i.test(user);
  } catch {
    // ignore
  }
  return out;
}

function adaptProxyForSession(proxyUrl, opts = {}) {
  const raw = String(proxyUrl || '').trim();
  if (!raw) {
    return {
      url: null,
      isoApplied: '',
      sessionId: '',
      countryChanged: false,
      sessionRefreshed: false,
      cityCleared: false,
      countryInjected: false,
      sessionInjected: false,
    };
  }
  if (dynamicProxyTagBlacklist.has(proxyHealthKey(raw)) && !opts.forceDynamicTags) {
    return {
      url: raw,
      isoApplied: '',
      sessionId: '',
      countryChanged: false,
      sessionRefreshed: false,
      cityCleared: false,
      countryInjected: false,
      sessionInjected: false,
    };
  }
  try {
    const u = new URL(raw);
    let user = decodeURIComponent(u.username || '');
    const origUser = user;
    const origCap = inspectProxyCapabilities(raw);
    const hostLow = (u.hostname || '').toLowerCase();
    const targetIsoUpper = String(opts.iso || '').trim().toUpperCase();
    const targetIso = targetIsoUpper.toLowerCase();
    let isoApplied = '';
    let sessionId = '';
    let countryChanged = false;
    let sessionRefreshed = false;
    let cityCleared = false;
    let countryInjected = false;
    let sessionInjected = false;

    const isoForTok = /^[a-z]{2}$/.test(targetIso) ? targetIso : (origCap.countryCode || '').toLowerCase().slice(0, 2);
    const nextTok = opts.forcedSessionId || `${isoForTok}${randomSessionToken(isoForTok ? 8 : 10)}`;

    // Placeholder syntax support: e.g. user-country-{iso}-ssid-{ssid}
    if (user && /\{(?:iso|country|ssid|session|rnd)\}/i.test(user)) {
      if (/^[a-z]{2}$/.test(targetIso)) {
        user = user
          .replace(/\{iso\}|\{country\}/g, targetIso)
          .replace(/\{ISO\}|\{COUNTRY\}/g, targetIsoUpper);
        isoApplied = targetIsoUpper;
        countryChanged = true;
      }
      if (/\{(?:ssid|session|rnd)\}/i.test(user)) {
        user = user.replace(/\{(?:ssid|session|rnd)\}/gi, nextTok);
        sessionId = nextTok;
        sessionRefreshed = true;
      }
    }

    if (opts.autoCountry !== false && /^[a-z]{2}$/.test(targetIso) && user) {
      const prevIsoUpper = origCap.countryCode || '';
      const actuallyDifferent = !prevIsoUpper || prevIsoUpper !== targetIsoUpper;

      const next1 = user.replace(
        /([_-](?:country|cc|region|cnt)[_-])([a-zA-Z]{2})(?=[_-]|$)/gi,
        (_, p1, prevCode) => `${p1}${prevCode === prevCode.toUpperCase() ? targetIsoUpper : targetIso}`
      );
      const next2 = next1.replace(
        /((?:country|cc|region)[=:])([a-zA-Z]{2})(?=[;&,\-_]|$)/gi,
        (_, p1, prevCode) => `${p1}${prevCode === prevCode.toUpperCase() ? targetIsoUpper : targetIso}`
      );
      const next3 = next2.replace(
        /(__cr\.)([a-zA-Z]{2})(?=[._;\-]|$)/gi,
        (_, p1, prevCode) => `${p1}${prevCode === prevCode.toUpperCase() ? targetIsoUpper : targetIso}`
      );
      if (next3 !== user) {
        user = next3;
        isoApplied = targetIsoUpper;
        countryChanged = actuallyDifferent;
      } else if (!/country|__cr\.|-cc-|_cc-|-region-/i.test(user)) {
        const allowInject = origCap.isRotatingGateway || opts.allowGenericInject !== false;
        if (allowInject) {
          if (hostLow.includes('dataimpulse')) {
            user = `${user}__cr.${targetIso}`;
          } else if (hostLow.includes('iproyal') || (/_(?:session|lifetime|city)[_-]/i.test(user) && !/-/.test(user))) {
            user = /([_-](?:ssid|session|sessid|ses|sid|sticky)[_-])/i.test(user)
              ? user.replace(/([_-](?:ssid|session|sessid|ses|sid|sticky)[_-])/i, `_country-${targetIso}$1`)
              : `${user}_country-${targetIso}`;
          } else if (/([_-](?:ssid|session|sessid|ses|sid|sticky)[_-])/i.test(user)) {
            user = user.replace(/([_-](?:ssid|session|sessid|ses|sid|sticky)[_-])/i, `-country-${targetIso}$1`);
          } else {
            user = `${user}-country-${targetIso}`;
          }
          isoApplied = targetIsoUpper;
          countryChanged = true;
          countryInjected = !origCap.isNiceProxy && !origCap.isRotatingGateway;
        }
      }

      // CRITICAL: Country and city must match for 9Proxy/NiceProxy to succeed!
      // If country switched and no city override for that country was provided, remove mismatched -city-xxx tag.
      if (actuallyDifferent && !opts.city && origCap.hasCityTag) {
        const strippedCity = user
          .replace(/([_-])city[_-][A-Za-z0-9_]+(?=[_-]|$)/gi, '')
          .replace(/(?:^|[;&,])city[=:][A-Za-z0-9_]+/gi, '');
        if (strippedCity !== user) {
          user = strippedCity;
          cityCleared = true;
        }
      }
      if (opts.city) {
        const cleanCity = String(opts.city).trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
        if (cleanCity) {
          if (/[_-]city[_-][A-Za-z0-9_]+/i.test(user)) {
            user = user.replace(/([_-]city[_-])[A-Za-z0-9_]+/i, `$1${cleanCity}`);
          } else if (/([_-](?:country|cc)[_-][a-z]{2})/i.test(user)) {
            user = user.replace(/([_-](?:country|cc)[_-][a-z]{2})/i, `$1-city-${cleanCity}`);
          }
        }
      }
    }

    if (opts.refreshSession && user) {
      const next1 = user.replace(/([_-](?:ssid|session|sessid|ses|sid|sticky)[_-])([A-Za-z0-9]{1,32})(?=[_-]|$)/gi, (_, p1) => `${p1}${nextTok}`);
      const next2 = next1.replace(/((?:ssid|session|sessid|ses|sid|sticky)[=:])([A-Za-z0-9]{1,32})(?=[;&,\-_]|$)/gi, (_, p1) => `${p1}${nextTok}`);
      if (next2 !== next1 || next1 !== user) {
        user = next2;
        sessionId = nextTok;
        sessionRefreshed = true;
      } else if (origCap.isRotatingGateway || /[_-](?:country|cc)[_-][a-z]{2}/i.test(user)) {
        if (/([_-]sst[_-]\d+)/i.test(user)) {
          user = user.replace(/([_-]sst[_-]\d+)/i, `-ssid-${nextTok}$1`);
        } else if (hostLow.includes('iproyal') || (/_country-[a-z]{2}/i.test(user) && !/-/.test(user))) {
          user = `${user}_session-${nextTok}`;
        } else {
          user = `${user}-ssid-${nextTok}`;
        }
        sessionId = nextTok;
        sessionRefreshed = true;
        sessionInjected = !origCap.isNiceProxy && !origCap.isRotatingGateway;
      }
    }

    if (user !== origUser) {
      u.username = user;
    }
    const finalCap = inspectProxyCapabilities(u.toString());
    if (!isoApplied) isoApplied = finalCap.countryCode;
    if (!sessionId) sessionId = finalCap.sessionId;

    return {
      url: u.toString().replace(/\/$/, ''),
      isoApplied,
      sessionId,
      countryChanged,
      sessionRefreshed,
      cityCleared,
      countryInjected,
      sessionInjected,
    };
  } catch {
    return {
      url: raw,
      isoApplied: '',
      sessionId: '',
      countryChanged: false,
      sessionRefreshed: false,
      cityCleared: false,
      countryInjected: false,
      sessionInjected: false,
    };
  }
}

function recordProxyHealth(proxyUrl, ok, latencyMs = 0, meta = {}) {
  if (!proxyUrl) return;
  const key = proxyHealthKey(proxyUrl);
  const prev = proxyHealth.get(key) || {
    okCount: 0,
    failCount: 0,
    streakFail: 0,
    lastLatencyMs: 0,
    exitIp: '',
    blockedUntil: 0,
    lastErr: '',
  };
  if (ok) {
    prev.okCount += 1;
    prev.streakFail = 0;
    if (latencyMs > 0) prev.lastLatencyMs = latencyMs;
    prev.blockedUntil = 0;
    prev.lastErr = '';
    if (meta.exitIp) prev.exitIp = meta.exitIp;
  } else {
    prev.failCount += 1;
    prev.streakFail += 1;
    if (meta.err) prev.lastErr = meta.err;
    if (prev.streakFail >= 2) {
      prev.blockedUntil = Date.now() + 90 * 1000;
    }
  }
  proxyHealth.set(key, prev);
}

function selectSmartProxy(pool, index, badProxies, mode = 'rotate', fallback = null) {
  const now = Date.now();
  const candidates = (pool || []).filter(
    (p) => (!badProxies || !badProxies.has(p) && !badProxies.has(proxyHealthKey(p))) && ((proxyHealth.get(proxyHealthKey(p))?.blockedUntil || 0) <= now)
  );
  const active = candidates.length > 0 ? candidates : (pool || []).filter((p) => !badProxies || (!badProxies.has(p) && !badProxies.has(proxyHealthKey(p))));
  if (active.length === 0) {
    const all = pool || [];
    if (all.length > 0) return all[index % all.length];
    return fallback || null;
  }
  if (mode === 'random') {
    return active[Math.floor(Math.random() * active.length)];
  }
  if (mode === 'fastest') {
    const scored = [...active].sort((a, b) => {
      const ha = proxyHealth.get(proxyHealthKey(a));
      const hb = proxyHealth.get(proxyHealthKey(b));
      const sa = (ha?.failCount || 0) * 800 + (ha?.lastLatencyMs || 1500) - (ha?.okCount || 0) * 150;
      const sb = (hb?.failCount || 0) * 800 + (hb?.lastLatencyMs || 1500) - (hb?.okCount || 0) * 150;
      return sa - sb;
    });
    return scored[index % Math.min(3, scored.length)];
  }
  return active[index % active.length];
}

function isValidPort(p) {
  if (!/^\d{1,5}$/.test(String(p))) return false;
  const n = Number(p);
  return n >= 1 && n <= 65535;
}

function validateProxyUrl(raw) {
  let s = (raw || '').trim();
  if (!s || /[\r\n\0]/.test(s)) return null;
  s = s.replace(/^\d{1,4}[.)]\s+/, '').trim();
  if (!s || /\s/.test(s)) return null;
  if (/^\d{1,5}$/.test(s)) return null;

  let scheme = 'http://';
  let rest = s;
  const schemeMatch = s.match(/^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)(.*)$/);
  if (schemeMatch) {
    const proto = schemeMatch[1].toLowerCase();
    if (!['http://', 'https://', 'socks4://', 'socks4a://', 'socks5://', 'socks5h://'].includes(proto)) {
      return null;
    }
    scheme = proto;
    rest = schemeMatch[2].replace(/\/+$/, '');
  }

  let candidate = '';
  if (rest.includes('@')) {
    const atIdx = rest.lastIndexOf('@');
    const left = rest.slice(0, atIdx);
    const right = rest.slice(atIdx + 1);
    const leftParts = left.split(':');
    const rightParts = right.split(':');
    if (
      leftParts.length === 2 &&
      isValidPort(leftParts[1]) &&
      rightParts.length >= 2 &&
      !isValidPort(rightParts[rightParts.length - 1])
    ) {
      const user = rightParts[0];
      const pass = rightParts.slice(1).join(':');
      candidate = `${scheme}${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${leftParts[0]}:${leftParts[1]}`;
    } else {
      candidate = `${scheme}${rest}`;
    }
  } else {
    const parts = rest.split(':');
    if (parts.length === 4 && isValidPort(parts[3])) {
      const [user, pass, host, port] = parts;
      if (!host) return null;
      candidate = `${scheme}${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${host}:${port}`;
    } else if (parts.length === 4 && isValidPort(parts[1])) {
      const [host, port, user, pass] = parts;
      if (!host) return null;
      candidate = `${scheme}${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${host}:${port}`;
    } else if (parts.length === 2 && isValidPort(parts[1])) {
      candidate = `${scheme}${parts[0]}:${parts[1]}`;
    } else {
      candidate = `${scheme}${rest}`;
    }
  }

  try {
    const u = new URL(candidate);
    if (!['http:', 'https:', 'socks4:', 'socks4a:', 'socks5:', 'socks5h:'].includes(u.protocol)) {
      return null;
    }
    if (!u.hostname || !u.hostname.includes('.')) {
      if (u.hostname !== 'localhost') return null;
    }
    if (u.port && !isValidPort(u.port)) return null;
    return u.toString().replace(/\/$/, '');
  } catch {
    return null;
  }
}

function parseProxyLines(raw) {
  const out = [];
  const seen = new Set();
  for (const line of (raw || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const normalized = validateProxyUrl(trimmed);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  }
  return out;
}

function readGlobalProxies() {
  try {
    if (!fs.existsSync(FILES.proxies)) return [];
    return parseProxyLines(fs.readFileSync(FILES.proxies, 'utf-8'));
  } catch {
    return [];
  }
}

function writeGlobalProxies(list) {
  const unique = Array.from(new Set(list.map((x) => validateProxyUrl(x) || '').filter(Boolean)));
  fs.writeFileSync(FILES.proxies, unique.join('\n') + (unique.length ? '\n' : ''), 'utf-8');
}

function mergeRequestHeaders(baseHeaders, overrideHeaders) {
  const merged = {};
  const keyMap = {};
  const putAll = (src) => {
    for (const [k, v] of Object.entries(src || {})) {
      if (v === undefined || v === null || /[\r\n]/.test(k) || /[\r\n]/.test(String(v))) continue;
      const low = k.toLowerCase();
      if (low === 'accept-encoding') continue; // handled safely by curl --compressed / fetch
      if (keyMap[low]) delete merged[keyMap[low]];
      keyMap[low] = k;
      merged[k] = String(v);
    }
  };
  putAll(baseHeaders);
  putAll(overrideHeaders);
  return merged;
}

const proxyTrafficStats = {
  requests: 0,
  txBytes: 0,
  rxBytes: 0,
  savedWarmups: 0,
};

const autoIpRotator = {
  enabled: true,
  intervalSec: 60,
  cycleMax: 25,
  cycleStep: 1,
  rotationCount: 0,
  ipFamily: 4,
  ipv6Available: false,
  currentExitIp: '',
  lastRotatedAt: 0,
  lastReason: 'startup',
  proxyPoolOffset: 0,
  activeProxy: null,
  ipv4CooldownUntil: 0,
  ipv6CooldownUntil: 0,
  apiSyncLastAt: 0,
  apiSyncCount: 0,
  apiSyncErr: '',
};

async function probeHostIpFamilies() {
  try {
    const ok6 = await new Promise((resolve) => {
      const c = spawn('curl', ['-sS', '-I', '-6', '--connect-timeout', '3', '--max-time', '4', 'https://limited.facebook.com/reg/'], { shell: false });
      let out = '';
      c.stdout.on('data', (d) => { out += d.toString(); });
      c.on('close', (code) => resolve(code === 0 && /HTTP\//i.test(out)));
      c.on('error', () => resolve(false));
    });
    autoIpRotator.ipv6Available = Boolean(ok6);
  } catch {
    autoIpRotator.ipv6Available = false;
  }
  return autoIpRotator.ipv6Available;
}

async function fetchActiveExitIp(proxyUrl = null, ipFamily = 4) {
  try {
    const valid = proxyUrl ? validateProxyUrl(proxyUrl) : null;
    const targetUrl = valid ? 'https://api.ipify.org?format=json' : (ipFamily === 6 ? 'https://api6.ipify.org?format=json' : 'https://api.ipify.org?format=json');
    const r = await fetchViaProxyCurl(targetUrl, {}, { timeoutMs: 4500, ipFamily: valid ? undefined : ipFamily }, valid);
    const js = JSON.parse((r.text || '').trim());
    if (js && js.ip) {
      autoIpRotator.currentExitIp = String(js.ip).trim();
      return autoIpRotator.currentExitIp;
    }
  } catch {
    // ignore
  }
  return autoIpRotator.currentExitIp || '';
}

async function syncProxiesFromApiUrl(apiUrl) {
  const cleanUrl = String(apiUrl || '').trim();
  if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) return { ok: false, count: 0, err: 'Invalid API URL' };
  try {
    const res = await fetch(cleanUrl, { signal: AbortSignal.timeout(9000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.text();
    let candidates = [];
    const trimmed = body.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const js = JSON.parse(trimmed);
        const arr = Array.isArray(js) ? js : (Array.isArray(js?.data) ? js.data : Array.isArray(js?.proxies) ? js.proxies : Array.isArray(js?.results) ? js.results : []);
        for (const item of arr) {
          if (typeof item === 'string') candidates.push(item);
          else if (item && typeof item === 'object') {
            const host = item.ip || item.host || item.proxy_address || '';
            const port = item.port || '';
            const u = item.username || item.user || '';
            const p = item.password || item.pass || '';
            const proto = item.protocol || item.type || 'http';
            if (host && port) {
              candidates.push(u && p ? `${proto}://${u}:${p}@${host}:${port}` : `${proto}://${host}:${port}`);
            }
          }
        }
      } catch {
        // fallback to line parser
      }
    }
    if (candidates.length === 0) {
      candidates = trimmed.split(/[\r\n,]+/).map((s) => s.trim()).filter(Boolean);
    }
    const parsed = parseProxyLines(candidates.join('\n'));
    if (parsed.length > 0) {
      writeGlobalProxies(parsed);
      autoIpRotator.apiSyncLastAt = Date.now();
      autoIpRotator.apiSyncCount = parsed.length;
      autoIpRotator.apiSyncErr = '';
      return { ok: true, count: parsed.length, proxies: parsed };
    }
    autoIpRotator.apiSyncErr = 'No valid proxies in API response';
    return { ok: false, count: 0, err: 'No valid proxies found' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Sync failed';
    autoIpRotator.apiSyncErr = msg;
    return { ok: false, count: 0, err: msg };
  }
}

function getDirectIpFamilyForAttempt(attemptIdx = 0) {
  const now = Date.now();
  const v4Blocked = autoIpRotator.ipv4CooldownUntil > now;
  const v6Blocked = !autoIpRotator.ipv6Available || autoIpRotator.ipv6CooldownUntil > now;
  if (!autoIpRotator.ipv6Available) return 4;
  if (v4Blocked && !v6Blocked) return 6;
  if (v6Blocked && !v4Blocked) return 4;
  const base = autoIpRotator.ipFamily === 6 ? 6 : 4;
  return attemptIdx % 2 === 0 ? base : (base === 4 ? 6 : 4);
}

function markDirectIpLimit(ipFamily) {
  const until = Date.now() + 65 * 1000;
  if (ipFamily === 6) {
    autoIpRotator.ipv6CooldownUntil = until;
    autoIpRotator.ipFamily = 4;
  } else {
    autoIpRotator.ipv4CooldownUntil = until;
    if (autoIpRotator.ipv6Available) autoIpRotator.ipFamily = 6;
  }
}

function rotateOutboundIpState(reason = 'auto-1min', pool = []) {
  autoIpRotator.rotationCount += 1;
  autoIpRotator.cycleStep = (autoIpRotator.cycleStep % autoIpRotator.cycleMax) + 1;
  autoIpRotator.lastRotatedAt = Date.now();
  autoIpRotator.lastReason = reason;
  const list = Array.isArray(pool) && pool.length > 0 ? pool : readGlobalProxies();
  if (list.length > 0) {
    autoIpRotator.proxyPoolOffset = (autoIpRotator.proxyPoolOffset + 1) % list.length;
    autoIpRotator.activeProxy = selectSmartProxy(list, autoIpRotator.proxyPoolOffset, null, 'rotate', null);
  } else {
    autoIpRotator.activeProxy = null;
    if (autoIpRotator.ipv6Available) {
      const now = Date.now();
      const nextFam = autoIpRotator.ipFamily === 4 ? 6 : 4;
      if (nextFam === 6 && autoIpRotator.ipv6CooldownUntil <= now) autoIpRotator.ipFamily = 6;
      else if (nextFam === 4 && autoIpRotator.ipv4CooldownUntil <= now) autoIpRotator.ipFamily = 4;
      else autoIpRotator.ipFamily = nextFam;
    } else {
      autoIpRotator.ipFamily = 4;
    }
  }
  return autoIpRotator;
}

function formatBytes(bytes) {
  const b = Math.max(0, Number(bytes) || 0);
  if (b < 1024) return `${Math.round(b)} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function fetchViaProxyCurl(url, jar, opts = {}, proxyUrl = null) {
  const method = opts.method || 'GET';
  const timeoutSec = Math.max(4, Math.ceil((opts.timeoutMs || 25000) / 1000));
  const cookieStr = formatCookieHeader(jar);
  const marker = '__FBTOOLS_META__';

  let proxyEndpoint = null;
  let proxyAuth = null;
  if (proxyUrl) {
    const parsedPx = new URL(proxyUrl);
    // Use remote DNS resolution for SOCKS proxies so VPS DNS never leaks
    const curlProto =
      parsedPx.protocol === 'socks5:'
        ? 'socks5h:'
        : parsedPx.protocol === 'socks4:'
        ? 'socks4a:'
        : parsedPx.protocol;
    proxyEndpoint = `${curlProto}//${parsedPx.hostname}${parsedPx.port ? ':' + parsedPx.port : ''}`;
    if (parsedPx.username || parsedPx.password) {
      proxyAuth = `${decodeURIComponent(parsedPx.username)}:${decodeURIComponent(parsedPx.password)}`;
    }
  }

  const defaultHdrs = {
    'User-Agent': opts.ua || opts.headers?.['User-Agent'] || LITE_UA,
    'Accept-Language': 'en-US,en;q=0.9',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  };
  const hdrs = mergeRequestHeaders(defaultHdrs, opts.headers);
  if (cookieStr) hdrs.Cookie = cookieStr;

  const ipFamFlag = !proxyEndpoint && (opts.ipFamily === 4 || opts.ipFamily === 6) ? [`-${opts.ipFamily}`] : [];

  const args = [
    '-sS',
    '-L',
    '--http2',
    '--compressed',
    '--max-redirs',
    '6',
    '--connect-timeout',
    String(Math.min(6, timeoutSec)),
    '--max-time',
    String(timeoutSec),
    ...ipFamFlag,
    ...(proxyEndpoint ? ['--no-keepalive', '--max-filesize', String(opts.maxFilesize || 1572864)] : []),
    ...(opts.headOnly ? ['-I'] : []),
    '-i',
    ...(proxyEndpoint ? ['-x', proxyEndpoint] : []),
    ...(proxyAuth ? ['--proxy-user', proxyAuth] : []),
    '-X',
    method,
  ];

  for (const [k, v] of Object.entries(hdrs)) {
    args.push('-H', `${k}: ${v}`);
  }
  if (opts.body !== undefined) {
    args.push('--data-raw', opts.body);
  }
  args.push('-w', `\n${marker}%{http_code}|%{url_effective}|%{size_download}`);
  args.push(url);

  const rawOut = await new Promise((resolve, reject) => {
    const child = spawn('curl', args, { shell: false });
    const chunks = [];
    const errChunks = [];
    let aborted = false;
    const abortCheck = opts.shouldAbort
      ? setInterval(() => {
          if (opts.shouldAbort()) {
            aborted = true;
            try { child.kill('SIGKILL'); } catch { /* ignore */ }
          }
        }, 250)
      : null;
    child.stdout.on('data', (c) => chunks.push(c));
    child.stderr.on('data', (c) => errChunks.push(c));
    child.on('error', (err) => {
      if (abortCheck) clearInterval(abortCheck);
      reject(err);
    });
    child.on('close', (code) => {
      if (abortCheck) clearInterval(abortCheck);
      if (aborted) {
        reject(new Error('Aborted by user'));
      } else if (code !== 0 && chunks.length === 0) {
        reject(new Error(Buffer.concat(errChunks).toString('utf-8').trim() || `curl exited ${code}`));
      } else {
        resolve(Buffer.concat(chunks).toString('utf-8'));
      }
    });
  });

  const idx = rawOut.lastIndexOf(`\n${marker}`);
  const metaPart = idx >= 0 ? rawOut.slice(idx + marker.length + 1).trim() : '';
  const payload = idx >= 0 ? rawOut.slice(0, idx) : rawOut;
  const [statusStr, effUrl, dlSizeStr] = metaPart.split('|');
  const status = Number(statusStr) || 200;

  if (proxyEndpoint) {
    const hdrBytes = Object.entries(hdrs).reduce((acc, [k, v]) => acc + k.length + String(v).length + 4, 96);
    const bodyBytes = opts.body ? Buffer.byteLength(String(opts.body)) : 0;
    const dlBytes = Number(dlSizeStr) || Buffer.byteLength(payload || '');
    proxyTrafficStats.requests += 1;
    proxyTrafficStats.txBytes += hdrBytes + bodyBytes;
    proxyTrafficStats.rxBytes += dlBytes;
  }

  let rest = payload;
  while (rest.startsWith('HTTP/')) {
    const sepCrLf = rest.indexOf('\r\n\r\n');
    const sepLf = rest.indexOf('\n\n');
    let cut = -1;
    let step = 0;
    if (sepCrLf >= 0 && (sepLf < 0 || sepCrLf < sepLf)) {
      cut = sepCrLf;
      step = 4;
    } else if (sepLf >= 0) {
      cut = sepLf;
      step = 2;
    }
    if (cut < 0) break;
    const hdrBlock = rest.slice(0, cut);
    for (const line of hdrBlock.split(/\r?\n/)) {
      if (line.toLowerCase().startsWith('set-cookie:')) {
        const cookieVal = line.slice('set-cookie:'.length).trim();
        const first = cookieVal.split(';', 1)[0] || '';
        const eq = first.indexOf('=');
        if (eq > 0) {
          const k = first.slice(0, eq).trim();
          const v = first.slice(eq + 1).trim();
          if (k && v !== 'deleted') jar[k] = v;
          else if (k && v === 'deleted') delete jar[k];
        }
      }
    }
    rest = rest.slice(cut + step);
    while (/^[\r\n]+HTTP\//.test(rest)) {
      rest = rest.replace(/^[\r\n]+/, '');
    }
  }

  return { status, url: effUrl || url, text: rest };
}

function mergeSetCookies(jar, headers) {
  const rawList = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  if (rawList.length === 0) {
    const single = headers.get('set-cookie');
    if (single) rawList.push(single);
  }
  for (const line of rawList) {
    const first = line.split(';', 1)[0];
    const eq = first.indexOf('=');
    if (eq > 0) {
      const k = first.slice(0, eq).trim();
      const v = first.slice(eq + 1).trim();
      if (k && v !== 'deleted') jar[k] = v;
      else if (k && v === 'deleted') delete jar[k];
    }
  }
}

async function fetchWithJar(url, jar, opts = {}) {
  const validProxy = validateProxyUrl(opts.proxy);
  const t0 = Date.now();
  if (validProxy) {
    try {
      const res = await fetchViaProxyCurl(url, jar, opts, validProxy);
      if (res.status === 407) {
        const authErr = new Error('Proxy auth required (HTTP 407)');
        authErr.isProxyError = true;
        authErr.proxyUrl = validProxy;
        recordProxyHealth(validProxy, false, Date.now() - t0, { err: 'HTTP 407' });
        throw authErr;
      }
      recordProxyHealth(validProxy, res.status < 500, Date.now() - t0);
      return res;
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'proxy error';
      recordProxyHealth(validProxy, false, Date.now() - t0, { err: reason });
      if (opts.strictProxy !== false) {
        const pxErr = new Error(`Proxy failed (${reason})`);
        pxErr.isProxyError = true;
        pxErr.proxyUrl = validProxy;
        throw pxErr;
      }
      appendDebugLog(`proxy failed (${reason}), direct fallback`);
    }
  }

  if (opts.preferCurl || opts.ipFamily === 4 || opts.ipFamily === 6) {
    try {
      return await fetchViaProxyCurl(url, jar, opts, null);
    } catch (err) {
      if (opts.ipFamily === 6) {
        return await fetchViaProxyCurl(url, jar, { ...opts, ipFamily: 4 }, null);
      }
      throw err;
    }
  }

  let currentUrl = url;
  const maxRedirects = 6;
  const timeoutMs = opts.timeoutMs || 25000;
  let method = opts.method || 'GET';
  let body = opts.body;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const cookieStr = formatCookieHeader(jar);
    const baseHdrs = {
      'User-Agent': opts.ua || opts.headers?.['User-Agent'] || LITE_UA,
      'Accept-Language': 'en-US,en;q=0.9',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    };
    const finalHdrs = mergeRequestHeaders(baseHdrs, opts.headers);
    if (cookieStr) finalHdrs.Cookie = cookieStr;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(currentUrl, {
        method,
        headers: finalHdrs,
        body,
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(timer);
      mergeSetCookies(jar, res.headers);

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (loc) {
          currentUrl = new URL(loc, currentUrl).toString();
          if (res.status === 301 || res.status === 302 || res.status === 303) {
            method = 'GET';
            body = undefined;
          }
          continue;
        }
      }
      const text = await res.text();
      return { status: res.status, url: currentUrl, text };
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }
  throw new Error('Too many redirects');
}

async function testProxyTcp(target, checkExitIp = true, opts = {}) {
  const t0 = Date.now();
  const valid = validateProxyUrl(target);
  if (!valid) {
    return { proxy: target, ok: false, latencyMs: 0, error: 'Invalid proxy format' };
  }
  try {
    const parsed = new URL(valid);
    const port = Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80));
    await new Promise((resolve, reject) => {
      const s = net.createConnection({ host: parsed.hostname, port, timeout: 2200 }, () => {
        s.destroy();
        resolve();
      });
      s.on('error', (e) => {
        s.destroy();
        reject(e);
      });
      s.on('timeout', () => {
        s.destroy();
        reject(new Error('TCP timeout'));
      });
    });

    const fp = buildFingerprint('');
    const probeJar = {};
    const fbPromise = fetchViaProxyCurl(
      `${FB_REG_BASE}/reg/?cid=103&refsrc=deprecated&soft=hjk`,
      probeJar,
      { timeoutMs: 8000, ua: fp.ua, headers: fp.headers, headOnly: Boolean(opts.lite) },
      valid
    );
    const ipPromise = checkExitIp
      ? fetchViaProxyCurl('https://ip-info.9proxy.com', {}, { timeoutMs: 4500, ua: fp.ua }, valid)
          .then(async (r) => {
            try {
              const j = JSON.parse(r.text || '{}');
              if (j.ip) return { ip: j.ip, iso: j.iso2 || '', country: j.country || '', city: j.city || '', isp: j.isp || '' };
            } catch {
              // fallback
            }
            const r2 = await fetchViaProxyCurl('https://api.ipify.org?format=json', {}, { timeoutMs: 3000, ua: fp.ua }, valid);
            try {
              const j2 = JSON.parse(r2.text || '{}');
              return { ip: j2.ip || '', iso: '', country: '', city: '', isp: '' };
            } catch {
              return { ip: '', iso: '', country: '', city: '', isp: '' };
            }
          })
          .catch(() => ({ ip: '', iso: '', country: '', city: '', isp: '' }))
      : Promise.resolve({ ip: '', iso: '', country: '', city: '', isp: '' });

    const [probeRes, geoInfo] = await Promise.all([fbPromise, ipPromise]);
    const exitIp = geoInfo?.ip || '';
    const latencyMs = Date.now() - t0;
    const body = probeRes.text || '';
    const hasLsd = !opts.lite && Boolean(
      body.match(/"LSD",\[\],\{"token":"([^"]+)"/) || body.match(/name="lsd"[^>]*value="([^"]+)"/i)
    );
    if (probeRes.status >= 400) {
      recordProxyHealth(valid, false, latencyMs, { err: `HTTP ${probeRes.status}` });
      return { proxy: valid, ok: false, latencyMs, exitIp, geoInfo, hasLsd: false, error: `HTTP ${probeRes.status}` };
    }
    recordProxyHealth(valid, true, latencyMs, { exitIp });
    return { proxy: valid, ok: true, latencyMs, exitIp, geoInfo, hasLsd };
  } catch (err) {
    const latencyMs = Date.now() - t0;
    const msg = err instanceof Error ? err.message : 'unreachable';
    recordProxyHealth(valid, false, latencyMs, { err: msg });
    return { proxy: valid, ok: false, latencyMs, error: msg };
  }
}

// ----------------------------------------------------------------------------
// 4. Number Normalization, Cookie & HTML / JSONStream Form Parsing
// ----------------------------------------------------------------------------
function detectCountryFromNumber(raw, fallbackCc = '880', countryHintName = '') {
  const rawTrim = String(raw || '').trim();
  const explicitIntl = rawTrim.startsWith('+');
  let d = rawTrim.replace(/\D/g, '');
  if (!d) return null;
  let hadZeroZero = false;
  if (d.startsWith('00')) {
    d = d.slice(2);
    hadZeroZero = true;
  }
  if (!d || d.length > 15) return null;

  const hintIso = countryNameToIso(countryHintName);
  const fbCc = String(fallbackCc || '880').replace(/\D/g, '') || '880';
  const [fbNat, fbTrunk] = CC_INFO[fbCc] || [0, '0'];

  // Special case: Kazakhstan (+76 / +77) vs Russia (+7)
  if ((d.startsWith('76') || d.startsWith('77')) && d.length === 11 && (explicitIntl || hadZeroZero || fbCc !== '7')) {
    return { normalized: d, cc: '7', name: 'Kazakhstan', iso: 'KZ' };
  }

  // Local number with leading trunk 0 (not explicit + or 00) -> use fallback CC
  if (!explicitIntl && !hadZeroZero && d.startsWith('0')) {
    const stripped = fbTrunk && d.startsWith(fbTrunk) ? d.slice(fbTrunk.length) : d.replace(/^0+/, '');
    const full = fbCc + stripped;
    if (fbNat && full.length < fbCc.length + fbNat - 2) return null;
    if (full.length > 15 || full.length < 8) return null;
    const [name, iso] = COUNTRY_MAP[fbCc] || [countryHintName || 'Unknown', hintIso || '??'];
    return { normalized: full, cc: fbCc, name, iso: iso !== '??' ? iso : (hintIso || '??') };
  }

  // If digits look like an exact local number for fallbackCc (without CC prefix), treat as local fallbackCc
  if (!explicitIntl && !hadZeroZero && fbNat > 0 && d.length === fbNat && !d.startsWith(fbCc)) {
    const full = fbCc + d;
    if (full.length <= 15) {
      const [name, iso] = COUNTRY_MAP[fbCc] || [countryHintName || 'Unknown', hintIso || '??'];
      return { normalized: full, cc: fbCc, name, iso: iso !== '??' ? iso : (hintIso || '??') };
    }
  }

  // Auto-detect international country prefix (longest match 3 -> 2 -> 1)
  for (const len of [3, 2, 1]) {
    const prefix = d.slice(0, len);
    const mapped = COUNTRY_MAP[prefix];
    if (!mapped) continue;
    const info = CC_INFO[prefix];
    if (info && info[0] > 0) {
      const minLen = prefix.length + info[0] - (explicitIntl || hadZeroZero ? 2 : 1);
      const maxLen = prefix.length + info[0] + 2;
      if (d.length >= minLen && d.length <= Math.min(15, maxLen)) {
        return { normalized: d, cc: prefix, name: mapped[0], iso: mapped[1] };
      }
    } else if (d.length >= prefix.length + 7 && d.length <= 15) {
      if (len >= 2 || explicitIntl || hadZeroZero) {
        return { normalized: d, cc: prefix, name: mapped[0], iso: mapped[1] };
      }
    }
  }

  // Fallback to countryHintName if explicit international number has unmapped dial prefix
  if ((explicitIntl || hadZeroZero) && hintIso) {
    return { normalized: d, cc: d.slice(0, 3), name: countryHintName || hintIso, iso: hintIso };
  }

  // Fallback to default CC
  let out = d;
  if (!out.startsWith(fbCc)) {
    if (fbTrunk && out.startsWith(fbTrunk)) out = out.slice(fbTrunk.length);
    out = fbCc + out;
  }
  if (fbNat && out.length < fbCc.length + fbNat - 2) return null;
  if (out.length > 15 || out.length < 8) return null;
  const [name, iso] = COUNTRY_MAP[fbCc] || [countryHintName || 'Unknown', hintIso || '??'];
  return { normalized: out, cc: fbCc, name, iso: iso !== '??' ? iso : (hintIso || '??') };
}

function normNumber(raw, cc) {
  const det = detectCountryFromNumber(raw, cc);
  return det ? det.normalized : '';
}

function parsePcCloneTarget(raw, defaultCc) {
  const t = String(raw || '').trim();
  if (!t) return null;
  const urlUid = t.match(/(?:facebook\.com\/profile\.php\?id=|facebook\.com\/)([0-9]{5,20})/i);
  if (urlUid && urlUid[1]) return urlUid[1];
  const digits = t.replace(/\D/g, '');
  if (!digits) return null;
  if (/^1000\d{8,11}$|^615\d{10,12}$/.test(digits) || (digits.length >= 8 && digits.length <= 15 && (t.startsWith('+') || t.startsWith('00') || digits.length >= 11))) {
    return t.startsWith('+') ? digits : (t.startsWith('00') ? digits : normNumber(t, defaultCc) || digits);
  }
  return normNumber(t, defaultCc) || digits;
}

function numberVariants(num, cc) {
  const d = (num || '').replace(/\D/g, '');
  if (!d) return [''];
  const det = detectCountryFromNumber(`+${d}`, cc);
  const effCc = det?.cc || String(cc || '').replace(/\D/g, '');
  const out = [d, '+' + d, '00' + d];
  const [, trunk] = CC_INFO[effCc] || [0, '0'];
  if (effCc && d.startsWith(effCc) && d.length > effCc.length + 5) {
    out.push((trunk || '') + d.slice(effCc.length));
  }
  return Array.from(new Set(out));
}

function parseCookieHeader(raw) {
  const out = {};
  for (const part of (raw || '').replace(/\n/g, ';').split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k) out[k] = v;
    }
  }
  return out;
}

function normalizeBaseCookiesRaw(raw) {
  const parts = (raw || '')
    .replace(/\r?\n/g, ';')
    .split(';')
    .map((p) => p.trim())
    .filter((p) => p.includes('='));
  const keys = new Set(parts.map((p) => p.split('=', 1)[0].trim()));
  if (!keys.has('sb')) parts.push(`sb=${freshSb()}`);
  if (!keys.has('datr')) parts.push(`datr=${randTok(12)}`);
  if (!keys.has('wd')) parts.push('wd=360x800');
  if (!keys.has('m_pixel_ratio')) parts.push('m_pixel_ratio=2');
  return parts.join('; ');
}

function readForm(html, prefer = 'reg') {
  const forms = html.match(/<form[^>]*>[\s\S]*?<\/form>/gi) || [];
  let blk = html || '';
  if (forms.length > 0) {
    forms.sort((a, b) => {
      if (prefer === 'otp') {
        const al = a.toLowerCase();
        const bl = b.toLowerCase();
        const aHasOtp = OTP_FIELDS.some((k) => al.includes(`name="${k}"`) || al.includes(`name='${k}'`));
        const bHasOtp = OTP_FIELDS.some((k) => bl.includes(`name="${k}"`) || bl.includes(`name='${k}'`));
        if (aHasOtp !== bHasOtp) return aHasOtp ? -1 : 1;
        const aHasConfirm = al.includes('confirm') || al.includes('checkpoint');
        const bHasConfirm = bl.includes('confirm') || bl.includes('checkpoint');
        if (aHasConfirm !== bHasConfirm) return aHasConfirm ? -1 : 1;
        return b.length - a.length;
      }
      const aReg = a.includes('reg_email__');
      const bReg = b.includes('reg_email__');
      if (aReg !== bReg) return aReg ? -1 : 1;
      return b.length - a.length;
    });
    blk = forms[0] ?? '';
  }

  const actMatch = blk.match(/action=["']([^"']+)["']/i);
  const action = (actMatch ? actMatch[1] : '').replace(/&amp;/g, '&');
  const inputs = {};
  const selects = {};

  let submitChosen = false;
  const inputTags = blk.match(/<input[^>]*>/gi) || [];
  for (const tag of inputTags) {
    const nMatch = tag.match(/name=["']([^"']+)["']/i);
    if (!nMatch) continue;
    const name = nMatch[1];
    const tMatch = tag.match(/type=["']([^"']+)["']/i);
    const vMatch = tag.match(/value=["']([^"']*)["']/i);
    const itype = tMatch ? tMatch[1].toLowerCase() : 'text';
    const ival = vMatch ? vMatch[1] : '';

    if (itype === 'submit') {
      const ln = name.toLowerCase();
      const lv = ival.toLowerCase();
      if (prefer === 'otp' && ['resend', 'change', 'cancel', 'logout'].some((w) => ln.includes(w) || lv.includes(w))) {
        continue;
      }
      if (prefer === 'otp' && submitChosen) continue;
      submitChosen = true;
    }
    inputs[name] = [itype, ival];
  }

  if (prefer === 'otp' && !submitChosen) {
    const btnTags = blk.match(/<button[^>]*type=["']?submit["']?[^>]*>/gi) || [];
    for (const tag of btnTags) {
      const nMatch = tag.match(/name=["']([^"']+)["']/i);
      const vMatch = tag.match(/value=["']([^"']*)["']/i);
      if (nMatch) {
        const bname = nMatch[1];
        const bval = vMatch ? vMatch[1] : '1';
        if (!['resend', 'change', 'cancel', 'logout'].some((w) => bname.toLowerCase().includes(w) || bval.toLowerCase().includes(w))) {
          inputs[bname] = ['submit', bval];
          break;
        }
      }
    }
  }

  const selectTags = blk.match(/<select[^>]*>[\s\S]*?<\/select>/gi) || [];
  for (const sm of selectTags) {
    const nMatch = sm.match(/name=["']([^"']+)["']/i);
    if (!nMatch) continue;
    const opts = [];
    const optMatches = sm.matchAll(/<option[^>]*>([\s\S]*?)<\/option>/gi);
    for (const om of optMatches) {
      const valMatch = om[0].match(/value=["']([^"']*)["']/i);
      const txt = om[1].replace(/<[^>]+>/g, '').trim();
      opts.push([valMatch ? valMatch[1] : txt, txt]);
    }
    selects[nMatch[1]] = opts;
  }

  return { action, inputs, selects };
}

function tok(html, name) {
  if (name === 'lsd') {
    const mLsd = html.match(/"LSD",\[\],\{"token":"([^"]+)"\}/);
    if (mLsd) return mLsd[1];
  }
  const r1 = new RegExp(`name=["']${name}["'][^>]*?value=["']([^"']+)["']`, 'i');
  const r2 = new RegExp(`value=["']([^"']+)["'][^>]*?name=["']${name}["']`, 'i');
  const r3 = new RegExp(`"${name}"\\s*:\\s*"([^"]+)"`, 'i');
  const m1 = html.match(r1);
  if (m1) return m1[1];
  const m2 = html.match(r2);
  if (m2) return m2[1];
  const m3 = html.match(r3);
  if (m3) return m3[1];
  return '';
}

function fromXrefCookie(jar) {
  const raw = jar['x-referer'] || '';
  if (!raw) return { etok: '', dhash: '', cid: '' };
  try {
    const dec = decodeURIComponent(raw);
    return {
      etok: dec.match(/e_token=([A-Za-z0-9_\-]+)/)?.[1] ?? '',
      dhash: dec.match(/d_hash=([A-Za-z0-9_\-]+)/)?.[1] ?? '',
      cid: dec.match(/cid=(\d+)/)?.[1] ?? '',
    };
  } catch {
    return { etok: '', dhash: '', cid: '' };
  }
}

// ----------------------------------------------------------------------------
// 5. Facebook GraphQL Pre-Check, Limited Pringer Engine & OTP Confirmation
// ----------------------------------------------------------------------------
function decodeJsonEscapedStr(s) {
  return String(s || '')
    .replace(/\\u003C/gi, '<')
    .replace(/\\u003E/gi, '>')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u0027/gi, "'")
    .replace(/\\u003D/gi, '=')
    .replace(/\\\//g, '/')
    .replace(/\\"/g, '"')
    .replace(/\\n/g, ' ')
    .replace(/\\r/g, ' ')
    .replace(/\\t/g, ' ');
}

function extractBigPipeHtmlFragments(rawText) {
  const fragments = [];
  const raw = String(rawText || '');
  // Extract __html:"..." or markup strings inside BigPipe / JSONStream responses
  for (const m of raw.matchAll(/"__html"\s*:\s*"((?:\\.|[^"\\])*)"/g)) {
    fragments.push(decodeJsonEscapedStr(m[1]));
  }
  for (const m of raw.matchAll(/"(?:errorSummary|errorDescription|error_message|reg_error)"\s*:\s*"((?:\\.|[^"\\])*)"/g)) {
    fragments.push(decodeJsonEscapedStr(m[1]));
  }
  return fragments;
}

function extractVisibleText(html) {
  const raw = String(html || '');
  const bpFragments = extractBigPipeHtmlFragments(raw).join(' ');
  const domOnly = raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
  return `${domOnly} ${bpFragments}`
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function isRealNavigationUri(uri) {
  const u = String(uri || '').trim();
  if (!u || u.length > 500) return false;
  if (/^https?:\/\/static\.xx\.fbcdn\.net/i.test(u) || /\.(?:js|css|png|jpg|webp|svg|woff2?)(?:\?|$)/i.test(u)) {
    return false;
  }
  return true;
}

function extractFbResponseSignals(rawBody) {
  const raw = String(rawBody || '');
  const chunks = parseJsonStreamObjects(raw);
  const errTexts = [];
  const redirectUris = [];
  const htmlFragments = extractBigPipeHtmlFragments(raw);

  for (const ch of chunks) collectStringsAndUris(ch, errTexts, redirectUris);

  // Extract explicit redirect / navigation calls inside BigPipe JS (goURI, redirect_uri, etc.)
  for (const m of raw.matchAll(/"(?:redirect_uri|redirectUri|redirect)"\s*:\s*"([^"]+)"/gi)) {
    const u = decodeJsonEscapedStr(m[1]).trim();
    if (isRealNavigationUri(u)) redirectUris.push(u);
  }
  for (const m of raw.matchAll(/(?:goURI|URI\.redirect)\(\s*["']([^"']+)["']/gi)) {
    const u = decodeJsonEscapedStr(m[1]).trim();
    if (isRealNavigationUri(u)) redirectUris.push(u);
  }

  // Extract visible error elements from DOM or BigPipe __html fragments
  const combinedHtml = `${raw.replace(/<script[\s\S]*?<\/script>/gi, ' ')}\n${htmlFragments.join('\n')}`;
  for (const m of combinedHtml.matchAll(/class="[^"]*(?:error|_5s6c|_585n|mfsm|uiBoxRed)[^"]*"[^>]*>([\s\S]*?)<\/div>/gi)) {
    const t = m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (t.length > 4 && t.length < 280) errTexts.push(t);
  }

  // Explicit JSON errorSummary/errorDescription pairs
  for (const m of raw.matchAll(/"(?:errorSummary|errorDescription|error_message)"\s*:\s*"((?:\\.|[^"\\])*)"/g)) {
    const t = decodeJsonEscapedStr(m[1]).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (t.length > 3) errTexts.push(t);
  }

  return {
    errTexts: Array.from(new Set(errTexts)),
    redirectUris: Array.from(new Set(redirectUris.filter(isRealNavigationUri))),
    decodedHtml: combinedHtml,
    visibleText: extractVisibleText(raw),
  };
}

function parseJsonStreamObjects(rawText) {
  const objs = [];
  const raw = String(rawText || '').trim();
  if (!raw) return objs;
  for (const line of raw.split(/\r?\n/)) {
    const clean = line.trim().replace(/^for\s*\(\s*;\s*;\s*\)\s*;?/, '').trim();
    if (!clean || (clean[0] !== '{' && clean[0] !== '[')) continue;
    try {
      const parsed = JSON.parse(clean);
      if (parsed && typeof parsed === 'object') objs.push(parsed);
    } catch {
      // ignore non-json chunk
    }
  }
  if (objs.length === 0) {
    const cleanAll = raw.replace(/^for\s*\(\s*;\s*;\s*\)\s*;?/, '').trim();
    if (cleanAll.startsWith('{') || cleanAll.startsWith('[')) {
      try {
        const parsed = JSON.parse(cleanAll);
        if (parsed && typeof parsed === 'object') objs.push(parsed);
      } catch {
        // ignore
      }
    }
  }
  return objs;
}

function collectStringsAndUris(obj, errorsOut = [], urisOut = [], depth = 0) {
  if (!obj || depth > 8) return;
  if (Array.isArray(obj)) {
    for (const item of obj) collectStringsAndUris(item, errorsOut, urisOut, depth + 1);
    return;
  }
  if (typeof obj !== 'object') return;
  for (const [k, v] of Object.entries(obj)) {
    const lk = k.toLowerCase();
    if (typeof v === 'string') {
      if (
        ['errorsummary', 'errordescription', 'error_message', 'error', 'message', 'msg', 'notice'].includes(lk) &&
        v.trim().length > 3
      ) {
        errorsOut.push(decodeJsonEscapedStr(v).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      }
      if (['redirect', 'redirect_uri', 'redirecturi', 'next'].includes(lk) && v.trim()) {
        const cleanU = decodeJsonEscapedStr(v).trim();
        if (isRealNavigationUri(cleanU)) urisOut.push(cleanU);
      }
    } else if (v && typeof v === 'object') {
      collectStringsAndUris(v, errorsOut, urisOut, depth + 1);
    }
  }
}

const GQL_NO_ACCOUNT_PATTERNS = [
  'no account found',
  'your search did not return any results',
  'try again with other information',
  'no search results',
  "didn't match any account",
  'hakuna akaunti',
  'aucun compte',
  'no se encontr',
  'ninguna cuenta',
  'tidak ditemukan',
  'tiada akaun',
  'account not found',
  "couldn't find your account",
  'কোনো অ্যাকাউন্ট',
  '找不到帳號',
  '找不到账号',
  '無法找到',
  '无法找到',
  'لم يتم العثور على',
  'कोई खाता नहीं',
  'कोई खाता',
  'tidak ada akun',
  'nenhuma conta',
];

let gqlSessionCache = null;
let gqlHarvestInflight = null;

async function harvestGqlSessionDirect(forceRefresh = false, opts = {}) {
  const now = Date.now();
  if (!forceRefresh && gqlSessionCache && now - gqlSessionCache.fetchedAt < 8 * 60 * 1000 && gqlSessionCache.lsd) {
    return gqlSessionCache;
  }
  if (!forceRefresh && gqlHarvestInflight) {
    return gqlHarvestInflight;
  }

  gqlHarvestInflight = (async () => {
    const jar = {};
    try {
      const res = await fetchWithJar('https://www.facebook.com/login/identify/?locale=en_US', jar, {
        preferCurl: true,
        proxy: opts.proxy || null,
        ipFamily: opts.proxy ? undefined : (opts.ipFamily || (autoIpRotator.enabled ? getDirectIpFamilyForAttempt(0) : undefined)),
        strictProxy: opts.strictProxy !== false,
        timeoutMs: opts.timeoutMs || 12000,
        ua: DESKTOP_UA,
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          'sec-fetch-dest': 'document',
          'sec-fetch-mode': 'navigate',
          'sec-fetch-site': 'none',
          'sec-fetch-user': '?1',
          'upgrade-insecure-requests': '1',
        },
        shouldAbort: opts.shouldAbort,
      });
      const html = res.text || '';
      const lsd =
        html.match(/"LSD",\[\],\{"token":"([^"]+)"/)?.[1] ||
        html.match(/name=["']lsd["'][^>]*value=["']([^"']+)["']/i)?.[1] ||
        tok(html, 'lsd') ||
        DEFAULT_FB_LSD;
      const rev =
        html.match(/"client_revision":(\d+)/)?.[1] ||
        html.match(/"server_revision":(\d+)/)?.[1] ||
        html.match(/"__rev":(\d+)/)?.[1] ||
        '1055852612';
      const spinT = html.match(/"__spin_t":(\d+)/)?.[1] || String(Math.floor(Date.now() / 1000));
      const spinB = html.match(/"__spin_b":"([^"]+)"/)?.[1] || 'trunk';
      const hsi = html.match(/"hsi":"([^"]+)"/)?.[1] || '';

      const session = {
        lsd,
        jazoest: jazoest(lsd) || DEFAULT_GQL_JAZOEST,
        datr: jar.datr || '',
        jar,
        rev,
        spinT,
        spinB,
        hsi,
        ua: DESKTOP_UA,
        fetchedAt: Date.now(),
      };
      if (lsd && lsd !== DEFAULT_FB_LSD) {
        gqlSessionCache = session;
      }
      return session;
    } catch {
      return {
        lsd: DEFAULT_FB_LSD,
        jazoest: DEFAULT_GQL_JAZOEST,
        datr: '',
        jar: {},
        rev: '1055852612',
        spinT: String(Math.floor(Date.now() / 1000)),
        spinB: 'trunk',
        hsi: '',
        ua: DESKTOP_UA,
        fetchedAt: Date.now(),
      };
    } finally {
      gqlHarvestInflight = null;
    }
  })();

  return gqlHarvestInflight;
}

async function checkNumberGraphql(phoneNumber, opts = {}) {
  const numStr = String(phoneNumber || '').trim().startsWith('+')
    ? String(phoneNumber).trim()
    : `+${String(phoneNumber || '').replace(/\D/g, '')}`;
  const digits = numStr.replace(/\D/g, '');
  if (!digits) return { status: 'unknown', nameHint: '', reason: 'invalid phone' };

  const sess = opts.lsd
    ? {
        lsd: opts.lsd,
        jazoest: jazoest(opts.lsd) || DEFAULT_GQL_JAZOEST,
        jar: opts.jar ? { ...opts.jar } : {},
        rev: opts.rev || '1055852612',
        spinT: String(Math.floor(Date.now() / 1000)),
        spinB: 'trunk',
        hsi: opts.hsi || '',
        ua: DESKTOP_UA,
      }
    : await harvestGqlSessionDirect(Boolean(opts.forceRefreshSession), {
        timeoutMs: Math.min(opts.timeoutMs || 12000, 12000),
        proxy: opts.proxy || null,
        ipFamily: opts.proxy ? undefined : opts.ipFamily,
        shouldAbort: opts.shouldAbort,
      });

  const lsd = sess.lsd || DEFAULT_FB_LSD;
  const hdrs = {
    'User-Agent': sess.ua || DESKTOP_UA,
    Accept: '*/*',
    'Accept-Language': 'en-US,en;q=0.9',
    'Content-Type': 'application/x-www-form-urlencoded',
    'x-fb-friendly-name': 'CAAFBAccountSearchViewQuery',
    'x-asbd-id': '359341',
    'x-fb-lsd': lsd,
    origin: 'https://www.facebook.com',
    referer: 'https://www.facebook.com/login/identify/',
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'cors',
    'sec-fetch-dest': 'empty',
  };
  const variables = {
    params: {
      cipher_text: DEFAULT_GQL_CIPHER,
      context: 'recover',
      event_request_id: crypto.randomUUID(),
      friend_name: '',
      search_query: numStr,
      waterfall_id: crypto.randomUUID(),
    },
  };
  const payload = new URLSearchParams({
    av: '0',
    __aaid: '0',
    __user: '0',
    __a: '1',
    __req: '5',
    __hs: sess.hsi || '',
    dpr: '1',
    __ccg: 'EXCELLENT',
    __rev: sess.rev || '1055852612',
    __comet_req: '15',
    lsd,
    jazoest: sess.jazoest || jazoest(lsd) || DEFAULT_GQL_JAZOEST,
    __spin_r: sess.rev || '1055852612',
    __spin_b: sess.spinB || 'trunk',
    __spin_t: sess.spinT || String(Math.floor(Date.now() / 1000)),
    fb_api_caller_class: 'RelayModern',
    fb_api_req_friendly_name: 'CAAFBAccountSearchViewQuery',
    server_timestamps: 'true',
    variables: JSON.stringify(variables),
    doc_id: DEFAULT_GQL_DOC_ID,
  }).toString();

  const jar = { ...(sess.jar || {}) };
  const gqlIpFam = opts.proxy ? undefined : (opts.ipFamily || (autoIpRotator.enabled ? getDirectIpFamilyForAttempt(0) : undefined));
  try {
    const res = await fetchWithJar(FB_GRAPHQL_URL, jar, {
      preferCurl: true,
      method: 'POST',
      headers: hdrs,
      body: payload,
      ua: sess.ua || DESKTOP_UA,
      timeoutMs: opts.timeoutMs || 15000,
      proxy: opts.proxy || null,
      ipFamily: gqlIpFam,
      strictProxy: opts.strictProxy !== false,
      shouldAbort: opts.shouldAbort,
    });
    if (res.status !== 200) {
      const isRl = res.status === 429;
      if (isRl && !opts.proxy && gqlIpFam) markDirectIpLimit(gqlIpFam);
      return { status: isRl ? 'ratelimit' : 'unknown', nameHint: '', reason: `HTTP ${res.status}` };
    }
    const clean = (res.text || '').trim().replace(/^for\s*\(\s*;\s*;\s*\)\s*;?/, '');
    const js = JSON.parse(clean);
    if (js?.error) {
      if ((js.error === 1357054 || js.error === 1357004) && !opts._retriedSession && !opts.lsd) {
        gqlSessionCache = null;
        return checkNumberGraphql(phoneNumber, { ...opts, forceRefreshSession: true, _retriedSession: true });
      }
      const errMsg = js.errorSummary || js.errorDescription || `FB Err ${js.error}`;
      const isRl = js.error === 1675004 || /too many|rate limit|try again|blocked|temporarily|slow down/i.test(errMsg);
      if (isRl) {
        if (!opts.proxy && gqlIpFam) markDirectIpLimit(gqlIpFam);
        rotateOutboundIpState('gql-ratelimit', readGlobalProxies());
      }
      return {
        status: isRl ? 'ratelimit' : 'unknown',
        nameHint: '',
        reason: errMsg,
      };
    }
    const search = js?.data?.caa_ar_fb_account_search || {};
    const accounts = Array.isArray(search.accounts) ? search.accounts : [];
    const desc = String(search?.error_content?.description || '').trim();
    const descLow = desc.toLowerCase();
    const errStyle = String(search?.error_style || '').toUpperCase();

    if (accounts.length > 0 || search.redirect_uri || (search.num_results_shown !== undefined && search.num_results_shown > 0)) {
      const hint = String(accounts[0]?.name || '').trim();
      return { status: 'taken', nameHint: hint, reason: `Found account` };
    }
    if (
      GQL_NO_ACCOUNT_PATTERNS.some((p) => descLow.includes(p)) ||
      (errStyle === 'INLINE_IDENTIFIER' && !search.redirect_uri && Number(search.num_results_shown || 0) === 0)
    ) {
      return { status: 'free', nameHint: '', reason: 'No account found' };
    }
    if (/too many|rate limit|try again|blocked|temporarily|slow down|限制|頻率/i.test(descLow)) {
      if (!opts.proxy && gqlIpFam) markDirectIpLimit(gqlIpFam);
      return { status: 'ratelimit', nameHint: '', reason: desc.slice(0, 80) };
    }
    return { status: 'unknown', nameHint: '', reason: desc ? desc.slice(0, 80) : 'Unrecognized GraphQL response' };
  } catch (err) {
    if (err && err.isProxyError) throw err;
    return {
      status: 'unknown',
      nameHint: '',
      reason: err instanceof Error ? err.message : 'GraphQL failed',
    };
  }
}

async function harvestTokens(cfg, jar, trace, proxy, opts = {}) {
  const timeoutMs = (cfg.timeout || 18) * 1000;
  const px = proxy !== undefined ? proxy : cfg.proxy;
  const strictProxy = cfg.strict_proxy !== false;
  const fp = opts.fp || buildFingerprint(cfg.cc);
  const proxySaver = cfg.proxy_saver !== false && !opts.forceWarmup;
  if (!proxySaver) {
    try {
      await fetchWithJar('https://www.facebook.com/', jar, {
        timeoutMs: Math.min(timeoutMs, 8000),
        proxy: px,
        strictProxy,
        ua: fp.ua,
        headers: { ...fp.headers, 'sec-fetch-site': 'none' },
        shouldAbort: opts.shouldAbort,
      });
    } catch (err) {
      if (err && err.isProxyError) {
        trace.push(`proxy err: ${err.message}`);
        throw err;
      }
    }
  } else if (px) {
    proxyTrafficStats.savedWarmups += 1;
  }

  const hosts = [
    [`${FB_REG_BASE}/reg/?cid=103&refsrc=deprecated&soft=hjk`, 'https://www.facebook.com/', fp.ua, fp.headers],
    ['https://www.facebook.com/r.php?locale=en_US', 'https://www.facebook.com/', DESKTOP_UA, { 'User-Agent': DESKTOP_UA }],
    ['https://m.facebook.com/reg/?cid=103&refid=8', 'https://m.facebook.com/', fp.ua, fp.headers],
  ];

  let fallbackToken = null;

  for (const [url, ref, ua, hdrs] of hosts) {
    if (opts.shouldAbort && opts.shouldAbort()) break;
    const host = new URL(url).host;
    try {
      const r = await fetchWithJar(url, jar, {
        headers: { ...hdrs, Referer: ref },
        timeoutMs: Math.min(timeoutMs, 12000),
        proxy: px,
        strictProxy,
        ua,
        shouldAbort: opts.shouldAbort,
      });
      const html = r.text || '';
      const redirectedIg = (r.url || '').includes('/ig/login_via/');
      const isLimited = host === 'limited.facebook.com';
      const isCometSpa =
        !isLimited &&
        !html.includes('reg_email__') &&
        (html.includes('CAARegistrationFormDesktop') || html.includes('CAAFBRegistrationHomepageRoot'));
      trace.push(`reg ${r.status}/${html.length}B (${host}${redirectedIg ? '->ig' : isCometSpa ? '->comet' : ''})`);
      const { action, inputs, selects } = readForm(html, 'reg');

      const lsd = inputs.lsd?.[1] || tok(html, 'lsd');
      const xrTokens = fromXrefCookie(jar);
      const xref = decodeURIComponent(jar['x-referer'] || '');
      const blob = `${html}\n${decodeURIComponent(r.url || '')}\n${action || ''}\n${xref}`;

      const etok =
        inputs.e_token?.[1] ||
        tok(html, 'e_token') ||
        xrTokens.etok ||
        (blob.match(/(?:^|[^a-zA-Z0-9_])e_token[=":\s]+([A-Za-z0-9_\-]{6,})/)?.[1] ?? '');
      const dhash =
        inputs.d_hash?.[1] ||
        tok(html, 'd_hash') ||
        xrTokens.dhash ||
        (blob.match(/(?:^|[^a-zA-Z0-9_])d_hash[=":\s]+([A-Za-z0-9_\-]{6,})/)?.[1] ?? '');
      const cid =
        inputs.cid?.[1] ||
        tok(html, 'cid') ||
        xrTokens.cid ||
        (blob.match(/cid=(\d+)/)?.[1] ?? '103');
      const regInstance =
        inputs.reg_instance?.[1] ||
        (blob.match(/"reg_instance"\s*:\s*"([A-Za-z0-9_\-]+)"/)?.[1] ?? '');

      const base = `https://${host}`;
      const q = [];
      if (etok) q.push('e_token=' + etok);
      if (dhash) q.push('d_hash=' + dhash);
      if (cid) q.push('cid=' + cid);
      q.push('app_version=310', 'tg=201', 'cct=0', 'src=0', 'soft=hjk');
      const qs = '?' + q.join('&');

      const acts = [];
      if (isLimited) {
        acts.push(`${FB_REG_BASE}/reg/submit/?app_id=103&multi_step_form=1&skip_suma=0&shouldForceMTouch=1`);
      } else {
        if (action) acts.push(action.startsWith('http') ? action : new URL(action, base).toString());
        acts.push(`${base}/reg/submit/${qs}`, `${base}/mreg/submit/${qs}`);
      }

      const candidate = {
        inputs,
        selects,
        actions: Array.from(new Set(acts)),
        base,
        lsd,
        etok,
        dhash,
        cid,
        regInstance,
        ua,
        fp,
        src: url,
        qs,
        isLimited,
        hasClassicForm: html.includes('reg_email__'),
        isCometSpa,
      };

      if (isLimited && r.status < 400 && lsd) {
        trace.push(`limited lsd=${lsd.slice(0, 8)} fp=${fp.model}`);
        return candidate;
      }
      if (html.includes('reg_email__') || (r.status < 400 && !redirectedIg && (regInstance || etok) && lsd)) {
        trace.push(`tok e=${etok ? 'y' : 'n'} d=${dhash ? 'y' : 'n'} ri=${regInstance ? 'y' : 'n'} f=${Object.keys(inputs).length}`);
        return candidate;
      }
      if (!fallbackToken && r.status < 400 && (lsd || etok)) {
        fallbackToken = candidate;
      }
    } catch (err) {
      if (err && err.isProxyError) {
        trace.push(`get ${host} ${err.message}`);
        throw err;
      }
      trace.push(`get ${host} ${err instanceof Error ? err.name : 'Err'}`);
    }
  }
  if (fallbackToken) {
    trace.push(`tok-fallback lsd=${fallbackToken.lsd ? 'y' : 'n'} e=${fallbackToken.etok ? 'y' : 'n'}`);
    return fallbackToken;
  }
  return null;
}

async function trySkip(jar, html, base, timeoutMs, proxy, fp = null) {
  const hdrs = fp ? fp.headers : undefined;
  const ua = fp ? fp.ua : LITE_UA;
  const linkMatches = (html || '').matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi);
  for (const m of linkMatches) {
    const rawUrl = (m[1] || '').replace(/&amp;/g, '&');
    const txt = (m[2] || '').replace(/<[^>]+>/g, ' ').trim().toLowerCase();
    if (!SKIP_HINTS.some((h) => txt.includes(h))) continue;
    try {
      const target = new URL(rawUrl, base).toString();
      await fetchWithJar(target, jar, { timeoutMs, proxy, ua, headers: hdrs });
      if (jar.c_user) return true;
    } catch {
      // continue
    }
  }

  const formMatches = (html || '').matchAll(/<form[^>]*>[\s\S]*?<\/form>/gi);
  for (const fm of formMatches) {
    const block = fm[0];
    if (!/name=["'](skip|not_now|action)["']/i.test(block)) continue;
    const parsed = readForm(block, 'otp');
    if (!parsed.action) continue;
    try {
      const target = new URL(parsed.action, base).toString();
      const data = {};
      for (const [k, v] of Object.entries(parsed.inputs)) {
        data[k] = v[1];
      }
      if (!data.skip) data.skip = '1';
      await fetchWithJar(target, jar, {
        method: 'POST',
        body: new URLSearchParams(data).toString(),
        timeoutMs,
        proxy,
        ua,
        headers: { ...(hdrs || {}), 'Content-Type': 'application/x-www-form-urlencoded' },
      });
      if (jar.c_user) return true;
    } catch {
      // continue
    }
  }
  return false;
}

function extractUidFromHtml(html, url = '') {
  const mUrl = String(url || '').match(/[?&]id=(\d{6,})/);
  if (mUrl) return mUrl[1];
  const mCookie = String(html || '').match(/"c_user"\s*:\s*"?(\d{6,})"?/);
  if (mCookie && mCookie[1] !== '0') return mCookie[1];
  const mJson = String(html || '').match(/"USER_ID"\s*:\s*"(\d{6,})"/);
  if (mJson && mJson[1] !== '0') return mJson[1];
  return '';
}

async function resolveUid(jar, cfg, proxy, fp = null) {
  if (jar.c_user) return jar.c_user;
  const timeoutMs = (cfg.timeout || 35) * 1000;
  const uaMob = fp?.ua || LITE_UA;
  for (const [probeUrl, ua] of [
    [`${FB_REG_BASE}/profile.php`, uaMob],
    ['https://mbasic.facebook.com/profile.php', uaMob],
    ['https://www.facebook.com/me', DESKTOP_UA],
  ]) {
    try {
      const r = await fetchWithJar(probeUrl, jar, {
        timeoutMs,
        proxy,
        strictProxy: cfg.strict_proxy !== false,
        ua,
        headers: fp ? fp.headers : undefined,
      });
      if (jar.c_user) return jar.c_user;
      const uid = extractUidFromHtml(r.text, r.url);
      if (uid) {
        jar.c_user = uid;
        return uid;
      }
    } catch {
      // continue
    }
  }
  return '';
}

async function loginUid(phone, pw, cfg, jar, proxy, fp = null) {
  if (!phone || !pw) {
    return resolveUid(jar, cfg, proxy, fp);
  }
  const timeoutMs = (cfg.timeout || 35) * 1000;
  const strictProxy = cfg.strict_proxy !== false;
  const targets = [
    ['https://m.facebook.com/login/', 'https://m.facebook.com', fp?.ua || LITE_UA],
    ['https://www.facebook.com/login/', 'https://www.facebook.com', DESKTOP_UA],
  ];
  for (const [loginUrl, origin, ua] of targets) {
    try {
      const r = await fetchWithJar(loginUrl, jar, { timeoutMs, proxy, strictProxy, ua });
      const html = r.text || '';
      if ((r.url || '').includes('/unified/login_via/') && !html.includes('name="email"')) {
        continue;
      }
      const lsd = tok(html, 'lsd');
      const parsed = readForm(html, 'reg');
      const data = { email: phone, pass: pw, login: 'Log In' };
      if (lsd) {
        data.lsd = lsd;
        data.jazoest = jazoest(lsd);
      }
      for (const [k, [typ, val]] of Object.entries(parsed.inputs)) {
        if (typ === 'hidden' && !(k in data)) data[k] = val;
      }
      const act =
        parsed.action ||
        (origin.includes('www.')
          ? '/login/device-based/regular/login/?login_attempt=1'
          : '/login/device-based/regular/login/');
      const postUrl = new URL(act, origin).toString();
      const postRes = await fetchWithJar(postUrl, jar, {
        method: 'POST',
        body: new URLSearchParams(data).toString(),
        timeoutMs,
        proxy,
        strictProxy,
        ua,
        headers: {
          Referer: r.url || loginUrl,
          Origin: origin,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      });
      if (jar.c_user) return jar.c_user;
      const uidFromPost = extractUidFromHtml(postRes.text, postRes.url);
      if (uidFromPost) {
        jar.c_user = uidFromPost;
        return uidFromPost;
      }
    } catch {
      // try next target
    }
  }
  return resolveUid(jar, cfg, proxy, fp);
}

async function performOtpConfirm(item, code, cfg, baseCookieOverride) {
  const baseJar = parseCookieHeader(baseCookieOverride || '');
  const jar = { ...baseJar, ...(item.cookies || {}) };
  let px = (item.proxy || cfg.proxy || '').trim() || null;
  const strictProxy = cfg.strict_proxy !== false;
  const ua = item.ua || LITE_UA;
  let confirmUrl = item.confirm_url || `${FB_REG_BASE}/confirmphone.php`;
  let act = item.action || '';
  let flds = { ...(item.fields || {}) };
  const timeoutMs = ((cfg.timeout || 35) + 5) * 1000;

  const safeConfirmFetch = async (url, fOpts = {}) => {
    try {
      return await fetchWithJar(url, jar, { ...fOpts, timeoutMs, proxy: px, strictProxy, ua });
    } catch (err) {
      if (err && err.isProxyError && /407/.test(err.message || '') && cfg.proxy && px !== cfg.proxy) {
        dynamicProxyTagBlacklist.add(proxyHealthKey(cfg.proxy));
        px = cfg.proxy;
        item.proxy = cfg.proxy;
        return await fetchWithJar(url, jar, { ...fOpts, timeoutMs, proxy: px, strictProxy, ua });
      }
      throw err;
    }
  };

  if (!act && /\/reg\/submit\//i.test(confirmUrl) && !jar.c_user) {
    return { status: 'FAIL', err: 'Incomplete/failed signup session (no real Facebook confirm form)' };
  }

  if (!act) {
    try {
      const r = await safeConfirmFetch(confirmUrl);
      confirmUrl = r.url || confirmUrl;
      const parsed = readForm(r.text || '', 'otp');
      act = parsed.action;
      flds = Object.fromEntries(Object.entries(parsed.inputs).map(([k, v]) => [k, v[1]]));
      if (!act && (confirmUrl.includes('/unified/login_via/') || confirmUrl.includes('/login'))) {
        return { status: 'FAIL', err: 'Session expired or not logged in for OTP confirmation' };
      }
    } catch (err) {
      return { status: 'FAIL', err: err instanceof Error ? err.message : 'Network error' };
    }
  }

  if (!act || /\/reg\/submit\//i.test(act)) {
    return { status: 'FAIL', err: 'no confirm form' };
  }

  let resolvedAct;
  let baseOrigin;
  try {
    resolvedAct = new URL(act, confirmUrl).toString();
    baseOrigin = new URL(resolvedAct).origin;
  } catch {
    return { status: 'FAIL', err: 'Invalid confirm form action URL' };
  }
  const fld = OTP_FIELDS.find((k) => k in flds) || 'code';
  if (code) {
    flds[fld] = code;
  }

  let r;
  try {
    r = await safeConfirmFetch(resolvedAct, {
      method: 'POST',
      body: new URLSearchParams(flds).toString(),
      headers: {
        Referer: confirmUrl,
        Origin: baseOrigin,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    });
  } catch (err) {
    return { status: 'FAIL', err: err instanceof Error ? err.message : 'Post failed' };
  }

  const body = r.text || '';
  const visibleLow = extractVisibleText(body).toLowerCase();
  if (jar.c_user && jar.xs) {
    return { status: 'OK', uid: jar.c_user, cookies: orderCookies(jar) };
  }
  const directUid = extractUidFromHtml(body, r.url);
  if (directUid && jar.xs) {
    jar.c_user = directUid;
    return { status: 'OK', uid: directUid, cookies: orderCookies(jar) };
  }
  if (WRONG_CODE_WORDS.some((w) => visibleLow.includes(w))) {
    return { status: 'WRONG' };
  }

  if (cfg.skip_probe) {
    const skippedOk = await trySkip(jar, body, baseOrigin, timeoutMs, px);
    if (skippedOk && jar.c_user) {
      return { status: 'OK', uid: jar.c_user, cookies: orderCookies(jar) };
    }
  }

  const nextForm = readForm(body, 'otp');
  if (
    nextForm.action &&
    !/\/reg\/submit\//i.test(nextForm.action) &&
    (nextForm.action.toLowerCase().includes('confirm') || (r.url || '').toLowerCase().includes('checkpoint'))
  ) {
    item.action = nextForm.action;
    item.fields = Object.fromEntries(Object.entries(nextForm.inputs).map(([k, v]) => [k, v[1]]));
    item.cookies = orderCookies(jar);
    item.confirm_url = r.url || confirmUrl;
    return { status: 'RETRY', item };
  }
  if ((r.url || '').toLowerCase().includes('/checkpoint')) {
    item.cookies = orderCookies(jar);
    item.confirm_url = r.url || confirmUrl;
    return { status: 'RETRY', item };
  }

  const resolved = await resolveUid(jar, cfg, px);
  if (resolved) {
    return { status: 'OK', uid: resolved, cookies: orderCookies(jar) };
  }

  return { status: 'FAIL', err: 'confirm rejected' };
}

function decodeHtmlAttrs(s) {
  return String(s || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function extractOtpResendTargets(html, baseUrl) {
  const signals = extractFbResponseSignals(html || '');
  const fullHtml = `${String(html || '')}\n${signals.decodedHtml || ''}`;
  const seenUrls = new Set();
  const seenForms = new Set();
  const links = [];
  const forms = [];
  const hasOtpInput = OTP_FIELDS.some((f) => new RegExp(`name=["']${f}["']`, 'i').test(fullHtml));

  const badTargetRe = /\b(voice|call|phone_call|whatsapp|change_contact|change_number|edit_phone|update_phone|logout|cancel|sign\s*out|use\s*email)\b/i;
  const resendHrefRe = /(?:confirm(?:phone|email|_code)?\/resend|resend_code|resend_sms|send_again|confirmphone\.php[^"']*resend|[?&](?:resend|send_again)=(?:1|true))/i;
  const resendTextRe = /(?:resend|send\s+(?:the\s+)?(?:code|sms|otp)\s*again|get\s+(?:a\s+)?new\s+(?:code|sms)|another\s+code|send\s+new\s+code|didn['’]t\s+(?:get|receive))/i;
  const initialSmsTextRe = /(?:send\s+(?:sms|code|otp)|get\s+code|text\s+me|receive\s+(?:sms|code)|continue)/i;

  const resolveSafe = (rawHref) => {
    const clean = decodeHtmlAttrs(rawHref).trim();
    if (!clean || clean.startsWith('#') || /^(?:javascript|mailto|tel):/i.test(clean)) return '';
    try {
      return new URL(clean, baseUrl).toString();
    } catch {
      return '';
    }
  };

  for (const m of fullHtml.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = resolveSafe(m[1]);
    if (!url) continue;
    const text = decodeHtmlAttrs(m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    if (badTargetRe.test(url) || badTargetRe.test(text)) continue;
    const hrefMatch = resendHrefRe.test(url);
    const textMatch = resendTextRe.test(text);
    const initMatch = !hasOtpInput && initialSmsTextRe.test(text) && /confirm|checkpoint|recover/i.test(url);
    if (hrefMatch || textMatch || initMatch) {
      if (!seenUrls.has(url)) {
        seenUrls.add(url);
        links.push({
          url,
          label: text || 'Resend link',
          score: (hrefMatch ? 3 : 0) + (textMatch ? 2 : 0) + (initMatch ? 1 : 0),
        });
      }
    }
  }

  // Also check ajaxify / data-href / data-uri attributes used on mobile touch buttons/anchors
  for (const m of fullHtml.matchAll(/\b(?:ajaxify|data-ajaxify|data-href|data-uri)=["']([^"']+)["']/gi)) {
    const url = resolveSafe(m[1]);
    if (!url || badTargetRe.test(url)) continue;
    if (resendHrefRe.test(url) && !seenUrls.has(url)) {
      seenUrls.add(url);
      links.push({ url, label: 'Mobile resend endpoint', score: 3 });
    }
  }

  for (const uri of signals.redirectUris || []) {
    if (resendHrefRe.test(uri) && !badTargetRe.test(uri)) {
      const url = resolveSafe(uri);
      if (url && !seenUrls.has(url)) {
        seenUrls.add(url);
        links.push({ url, label: 'Resend redirect', score: 2 });
      }
    }
  }

  const formBlocks = fullHtml.match(/<form\b[^>]*>[\s\S]*?<\/form>/gi) || [];
  for (const blk of formBlocks) {
    const actMatch = blk.match(/action=["']([^"']+)["']/i);
    const action = resolveSafe(actMatch ? actMatch[1] : baseUrl);
    if (!action || /\/reg\/submit\//i.test(action)) continue;

    const actionIsResend = resendHrefRe.test(action);
    const hiddenFields = {};
    const submitCandidates = [];

    for (const tag of blk.match(/<input\b[^>]*>/gi) || []) {
      const nM = tag.match(/name=["']([^"']+)["']/i);
      if (!nM) continue;
      const name = decodeHtmlAttrs(nM[1]);
      const tM = tag.match(/type=["']([^"']+)["']/i);
      const vM = tag.match(/value=["']([^"']*)["']/i);
      const itype = tM ? tM[1].toLowerCase() : 'text';
      const ival = vM ? decodeHtmlAttrs(vM[1]) : '';
      if (itype === 'hidden') {
        hiddenFields[name] = ival;
      } else if (itype === 'submit' || itype === 'button') {
        submitCandidates.push({ name, value: ival, label: `${name} ${ival}` });
      }
    }

    for (const bm of blk.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
      const attrs = bm[1] || '';
      const inner = decodeHtmlAttrs(bm[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      const nM = attrs.match(/name=["']([^"']+)["']/i);
      const vM = attrs.match(/value=["']([^"']*)["']/i);
      const tM = attrs.match(/type=["']([^"']+)["']/i);
      const btype = tM ? tM[1].toLowerCase() : 'submit';
      if (btype === 'reset') continue;
      submitCandidates.push({
        name: nM ? decodeHtmlAttrs(nM[1]) : '',
        value: vM ? decodeHtmlAttrs(vM[1]) : inner || '1',
        label: inner || (nM ? nM[1] : '') || (vM ? vM[1] : ''),
      });
    }

    const matchingSub = submitCandidates.find((s) => {
      if (badTargetRe.test(s.label)) return false;
      if (resendTextRe.test(s.label) || /\bresend\b|send_again|submit\[resend\]/i.test(s.label)) return true;
      if (!hasOtpInput && initialSmsTextRe.test(s.label) && /confirm|checkpoint/i.test(action)) return true;
      return false;
    });

    if (actionIsResend || matchingSub) {
      const fields = { ...hiddenFields };
      if (matchingSub && matchingSub.name) {
        fields[matchingSub.name] = matchingSub.value;
      } else if (!actionIsResend) {
        continue;
      }
      const sig = `${action}:${Object.keys(fields).sort().join(',')}`;
      if (!seenForms.has(sig)) {
        seenForms.add(sig);
        forms.push({
          action,
          fields,
          label: matchingSub?.label || 'Resend form',
          score: (actionIsResend ? 3 : 0) + (matchingSub ? 2 : 0),
        });
      }
    }
  }

  links.sort((a, b) => b.score - a.score);
  forms.sort((a, b) => b.score - a.score);
  return { links, forms, hasOtpInput };
}

async function performOtpResendOnce(item, cfg, baseCookieOverride, opts = {}) {
  const baseJar = parseCookieHeader(baseCookieOverride || '');
  const jar = { ...baseJar, ...(item.cookies || {}) };
  const strictProxy = cfg.strict_proxy !== false;
  const ua = item.ua || LITE_UA;
  const timeoutMs = ((cfg.timeout || 25) + 5) * 1000;

  const numDet = detectCountryFromNumber(`+${item.phone}`, cfg.cc, item.country || '');
  const effectiveIso = item.iso || item.proxyIso || (numDet?.iso && numDet.iso !== '??' ? numDet.iso : getCountryInfo(cfg.cc)[1]);
  let px = (item.proxy || '').trim() || null;
  if (!px && cfg.proxy) {
    const adapted = adaptProxyForSession(cfg.proxy, {
      iso: effectiveIso,
      autoCountry: cfg.auto_proxy_country !== false,
      refreshSession: cfg.auto_proxy_refresh !== false,
      forcedSessionId: item.proxySession || undefined,
    });
    px = adapted.url;
    if (px) item.proxy = px;
  }

  let confirmUrl = item.confirm_url || `${FB_REG_BASE}/confirmphone.php`;
  let html = opts.html || item._lastConfirmHtml || '';

  const safeFetch = async (url, fOpts = {}) => {
    try {
      return await fetchWithJar(url, jar, {
        ...fOpts,
        timeoutMs,
        proxy: px,
        strictProxy,
        ua,
        shouldAbort: opts.shouldAbort,
      });
    } catch (err) {
      if (err && err.isProxyError && /407/.test(err.message || '') && cfg.proxy && px !== cfg.proxy) {
        dynamicProxyTagBlacklist.add(proxyHealthKey(cfg.proxy));
        px = cfg.proxy;
        item.proxy = cfg.proxy;
        return await fetchWithJar(url, jar, {
          ...fOpts,
          timeoutMs,
          proxy: px,
          strictProxy,
          ua,
          shouldAbort: opts.shouldAbort,
        });
      }
      throw err;
    }
  };

  if (!html || (targets.forms.length === 0 && targets.links.length === 0)) {
    try {
      const initRes = await safeFetch('https://m.facebook.com/recover/initiate/?ars=facebook_login', {
        headers: {
          'User-Agent': ua,
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'sec-fetch-site': 'none',
          'sec-fetch-mode': 'navigate',
          'sec-fetch-dest': 'document',
        },
      });
      if (initRes.status < 400 && initRes.text && initRes.text.length > 200) {
        html = initRes.text;
        confirmUrl = initRes.url || confirmUrl;
        targets = extractOtpResendTargets(html, confirmUrl);
      }
    } catch {
      // ignore
    }
  }

  // If limited.facebook.com didn't expose HTML resend controls, probe m.facebook.com / mbasic with same cookies & sticky proxy
  if (targets.forms.length === 0 && targets.links.length === 0) {
    for (const host of ['https://m.facebook.com', 'https://mbasic.facebook.com']) {
      if (opts.shouldAbort && opts.shouldAbort()) break;
      try {
        const parsedCur = new URL(confirmUrl);
        if (parsedCur.origin === host) continue;
        const altUrl = `${host}${parsedCur.pathname}${parsedCur.search}`;
        const rAlt = await safeFetch(altUrl, { headers: { Referer: confirmUrl } });
        if (rAlt.status < 400 && (rAlt.text || '').length > 200) {
          const altTargets = extractOtpResendTargets(rAlt.text || '', rAlt.url || altUrl);
          if (altTargets.forms.length > 0 || altTargets.links.length > 0) {
            html = rAlt.text || html;
            confirmUrl = rAlt.url || altUrl;
            targets = altTargets;
            break;
          }
        }
      } catch {
        // try next fallback host
      }
    }
  }

  let rResend = null;
  let usedMethod = '';
  try {
    if (targets.forms.length > 0) {
      const f = targets.forms[0];
      usedMethod = `POST(${f.label.slice(0, 28)})`;
      const baseOrigin = new URL(f.action).origin;
      rResend = await safeFetch(f.action, {
        method: 'POST',
        body: new URLSearchParams(f.fields).toString(),
        headers: {
          Referer: confirmUrl,
          Origin: baseOrigin,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      });
    } else if (targets.links.length > 0) {
      const l = targets.links[0];
      usedMethod = `GET(${l.label.slice(0, 28)})`;
      rResend = await safeFetch(l.url, { headers: { Referer: confirmUrl } });
    } else {
      // Final safe attempt: explicit resend query param if on confirmphone.php
      const parsedCur = new URL(confirmUrl);
      if (/confirmphone\.php|confirm_code/i.test(parsedCur.pathname)) {
        parsedCur.searchParams.set('resend', '1');
        usedMethod = 'GET(confirm?resend=1)';
        rResend = await safeFetch(parsedCur.toString(), { headers: { Referer: confirmUrl } });
      } else {
        return { ok: false, reason: 'No resend link/form found on confirmation page', item };
      }
    }
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'Resend request failed', item };
  }

  const resBody = rResend?.text || '';
  const resUrl = rResend?.url || confirmUrl;
  if (rResend.status >= 400) {
    return { ok: false, reason: `Resend HTTP ${rResend.status}`, item };
  }

  if (jar.c_user && jar.xs) {
    return {
      ok: true,
      alreadyConfirmed: true,
      uid: jar.c_user,
      cookies: orderCookies(jar),
      via: usedMethod,
      item,
    };
  }
  const directUid = extractUidFromHtml(resBody, resUrl);
  if (directUid && jar.xs) {
    jar.c_user = directUid;
    return {
      ok: true,
      alreadyConfirmed: true,
      uid: directUid,
      cookies: orderCookies(jar),
      via: usedMethod,
      item,
    };
  }

  const signals = extractFbResponseSignals(resBody);
  const visLow = `${signals.errTexts.join(' ')} ${signals.visibleText}`.toLowerCase();
  if (
    visLow.includes('wait a few minutes') ||
    visLow.includes('too many codes') ||
    visLow.includes('too many attempts') ||
    visLow.includes('rate limit') ||
    visLow.includes('try again later')
  ) {
    return {
      ok: false,
      rateLimited: true,
      reason: signals.errTexts[0]?.slice(0, 100) || 'Facebook asked to wait before another resend',
      item,
    };
  }

  item.cookies = orderCookies(jar);
  item.confirm_url = resUrl;
  item._lastConfirmHtml = resBody;
  if (px) item.proxy = px;

  const refreshedForm = readForm(signals.decodedHtml, 'otp');
  if (
    refreshedForm.action &&
    !/\/reg\/submit\//i.test(refreshedForm.action) &&
    (OTP_FIELDS.some((k) => k in refreshedForm.inputs) || /confirm(?:phone|email|_code)|checkpoint/i.test(refreshedForm.action))
  ) {
    item.action = refreshedForm.action;
    item.fields = Object.fromEntries(Object.entries(refreshedForm.inputs).map(([k, v]) => [k, v[1]]));
  }
  const newLsd = tok(resBody, 'lsd');
  if (newLsd && item.fields) {
    item.fields.lsd = newLsd;
    item.fields.jazoest = tok(resBody, 'jazoest') || jazoest(newLsd);
  }

  item.resendCount = Number(item.resendCount || 0) + 1;
  item.lastResendAt = Date.now();

  return {
    ok: true,
    alreadyConfirmed: false,
    via: usedMethod,
    confirmUrl: item.confirm_url,
    resendCount: item.resendCount,
    item,
  };
}

async function performAutoOtpResends(item, cfg, baseCookieOverride, opts = {}) {
  const totalRounds = opts.rounds !== undefined
    ? Math.max(0, Math.min(3, Number(opts.rounds)))
    : Math.max(0, Math.min(3, Number(cfg.auto_otp_resend ?? 2)));
  let curItem = { ...item };
  let count = 0;
  const logs = [];

  if (totalRounds <= 0) {
    return { count: 0, alreadyConfirmed: false, item: curItem, logs };
  }

  const delays = [950, 1900, 2200];
  for (let round = 1; round <= totalRounds; round++) {
    if (opts.shouldAbort && opts.shouldAbort()) break;
    const waitMs = delays[Math.min(round - 1, delays.length - 1)];
    const okSleep = await sleepAbort(waitMs, opts.shouldAbort);
    if (!okSleep) break;
    if (opts.shouldAbort && opts.shouldAbort()) break;

    const stepRes = await performOtpResendOnce(curItem, cfg, baseCookieOverride, opts);
    if (stepRes.item) curItem = stepRes.item;

    if (stepRes.alreadyConfirmed) {
      count += 1;
      logs.push(`Resend ${round}/${totalRounds}: auto-confirmed UID=${stepRes.uid}`);
      if (opts.onStep) await opts.onStep(round, totalRounds, stepRes, curItem);
      return {
        count,
        alreadyConfirmed: true,
        uid: stepRes.uid,
        cookies: stepRes.cookies,
        item: curItem,
        logs,
      };
    }

    if (stepRes.ok) {
      count += 1;
      logs.push(`Resend ${round}/${totalRounds} OK via ${stepRes.via}`);
      if (opts.onStep) await opts.onStep(round, totalRounds, stepRes, curItem);
    } else {
      logs.push(`Resend ${round}/${totalRounds} stopped: ${stepRes.reason || 'failed'}`);
      if (opts.onStep) await opts.onStep(round, totalRounds, stepRes, curItem);
      if (stepRes.rateLimited || /no resend link\/form/i.test(stepRes.reason || '')) break;
    }
  }

  return { count, alreadyConfirmed: false, item: curItem, logs };
}

async function checkAccountLogin(item, cfg, baseCookieOverride) {
  const baseJar = parseCookieHeader(baseCookieOverride || '');
  const jar = { ...baseJar, ...(item.cookies || {}) };
  const px = (item.proxy || cfg.proxy || '').trim() || null;
  if (jar.c_user && jar.xs) {
    return { ok: true, uid: jar.c_user, cookies: orderCookies(jar) };
  }
  const pw = (item.pass || cfg.password || '').trim();
  const uid = await loginUid(item.phone, pw, cfg, jar, px);
  if (uid && jar.xs) {
    return { ok: true, uid, cookies: orderCookies(jar) };
  }
  if (uid) {
    return { ok: false, reason: 'Account UID found but requires confirmation/checkpoint before session cookie is issued.' };
  }
  // Check GraphQL to determine whether an account actually exists on Facebook at all
  try {
    const gql = await checkNumberGraphql(`+${item.phone}`, {
      cc: cfg.cc,
      proxy: px,
      strictProxy: cfg.strict_proxy !== false,
      timeoutMs: 18000,
    });
    if (gql.status === 'free') {
      return {
        ok: false,
        notCreated: true,
        reason: 'No Facebook account exists for this number (failed signup session).',
      };
    }
    if (gql.status === 'taken') {
      return {
        ok: false,
        existsOnFb: true,
        reason: 'Account exists on Facebook but login needs OTP / checkpoint confirmation.',
      };
    }
  } catch {
    // ignore gql fallback error
  }
  if (/\/reg\/submit\//i.test(item.confirm_url || '') && !item.action) {
    return {
      ok: false,
      notCreated: true,
      reason: 'Incomplete signup session (no confirmation form or account UID created).',
    };
  }
  return { ok: false, reason: 'Account still requires OTP / checkpoint confirmation.' };
}

async function runLimitedSignupStep({ phone, cleanPhone, fmt, pw, identity, fp, cfg, jar, px, trace, opts }) {
  const timeoutMs = (cfg.timeout || 18) * 1000;
  const strictProxy = cfg.strict_proxy !== false;
  const proxySaver = cfg.proxy_saver !== false;
  const ipFamily = px ? undefined : opts.ipFamily;

  // Step 1: Optional www.facebook.com homepage warmup (skipped in Proxy Saver mode to save ~500-900KB per ID)
  if (!proxySaver) {
    try {
      await fetchWithJar('https://www.facebook.com/', jar, {
        timeoutMs: Math.min(timeoutMs, 8000),
        proxy: px,
        ipFamily,
        strictProxy,
        ua: fp.ua,
        headers: { ...fp.headers, 'sec-fetch-site': 'none' },
        shouldAbort: opts.shouldAbort,
      });
    } catch (err) {
      if (err && err.isProxyError) throw err;
    }

    if (!(await sleepAbort(100 + Math.floor(Math.random() * 150), opts.shouldAbort))) {
      return { aborted: true };
    }
  } else if (px) {
    proxyTrafficStats.savedWarmups += 1;
    trace.push('px-saver');
  }

  // Step 2: GET limited.facebook.com registration entrypoint
  const regUrl = `${FB_REG_BASE}/reg/?cid=103&refsrc=deprecated&soft=hjk`;
  const extractLsdFromHtml = (html) =>
    html.match(/"LSD",\[\],\{"token":"([^"]+)"/) ||
    html.match(/name=["']lsd["'][^>]*value=["']([^"']+)["']/i) ||
    html.match(/value=["']([^"']+)["'][^>]*name=["']lsd["']/i);

  let rGet = await fetchWithJar(regUrl, jar, {
    timeoutMs: Math.min(timeoutMs, 14000),
    proxy: px,
    ipFamily,
    strictProxy,
    ua: fp.ua,
    headers: { ...fp.headers, Referer: 'https://www.facebook.com/', 'sec-fetch-site': 'same-site' },
    shouldAbort: opts.shouldAbort,
  });
  let regHtml = rGet.text || '';
  let mLsd = extractLsdFromHtml(regHtml);

  // HBX LSD_FAIL_AFTER_WIPE rule: if LSD token missing on first GET, wipe cookies & retry cleanly once
  if (!mLsd && cfg.hbx_mode) {
    trace.push('lsd-miss->wipe-retry');
    for (const k of Object.keys(jar)) delete jar[k];
    if (!(await sleepAbort(cfg.human_delay ? humanDelayMs(350, 750, 0) : 300, opts.shouldAbort))) {
      return { aborted: true };
    }
    rGet = await fetchWithJar(regUrl, jar, {
      timeoutMs: Math.min(timeoutMs, 14000),
      proxy: px,
      ipFamily,
      strictProxy,
      ua: fp.ua,
      headers: { ...fp.headers, Referer: 'https://www.facebook.com/', 'sec-fetch-site': 'same-site' },
      shouldAbort: opts.shouldAbort,
    });
    regHtml = rGet.text || '';
    mLsd = extractLsdFromHtml(regHtml);
    if (!mLsd && rGet.status < 400) {
      trace.push('LSD_FAIL_AFTER_WIPE');
      return { retryNext: true, err: 'LSD_FAIL_AFTER_WIPE (no LSD token after cookie wipe)', html: regHtml };
    }
  }

  const lsd = mLsd ? mLsd[1] : DEFAULT_FB_LSD;
  const jaz = tok(regHtml, 'jazoest') || jazoest(lsd);
  trace.push(`lim-get ${rGet.status}/${regHtml.length}B lsd=${lsd.slice(0, 6)} fp=${fp.profileLabel || fp.model}`);

  if (rGet.status >= 400) {
    return { retryNext: true, err: `limited GET HTTP ${rGet.status}` };
  }

  // Step 3: Realistic submit pacing (humanDelay Gaussian timing)
  const paceMs = cfg.human_delay
    ? (px ? humanDelayMs(600, 1400, 0.12) : humanDelayMs(1100, 2200, 0.15))
    : 300 + Math.floor(Math.random() * 250);
  if (!(await sleepAbort(paceMs, opts.shouldAbort))) {
    return { aborted: true };
  }

  // Step 4: Submit payload to limited.facebook.com/reg/submit/
  const regForm = readForm(regHtml, 'reg');
  const regInst = regForm.inputs?.reg_instance?.[1] || crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  const payload = new URLSearchParams({
    ccp: regForm.inputs?.ccp?.[1] || '2',
    reg_instance: regInst,
    submission_request: 'true',
    helper: '',
    reg_impression_id: regForm.inputs?.reg_impression_id?.[1] || crypto.randomUUID(),
    ns: regForm.inputs?.ns?.[1] || '1',
    zero_header_af_client: '',
    app_id: '103',
    logger_id: regForm.inputs?.logger_id?.[1] || crypto.randomUUID(),
    'field_names[0]': 'firstname',
    firstname: identity.first,
    lastname: identity.last,
    'field_names[1]': 'birthday_wrapper',
    birthday_day: String(identity.bd),
    birthday_month: String(identity.bm),
    birthday_year: String(identity.by),
    age_step_input: '',
    did_use_age: 'false',
    'field_names[2]': 'reg_email__',
    reg_email__: cleanPhone,
    'field_names[3]': 'sex',
    sex: identity.sex,
    preferred_pronoun: '',
    custom_gender: '',
    'field_names[4]': 'reg_passwd__',
    reg_passwd__: pw,
    was_shown_name_suggestions: 'false',
    did_use_suggested_name: 'false',
    use_custom_gender: 'false',
    guid: '',
    pre_form_step: '',
    submit: 'Sign up',
    lsd,
    jazoest: jaz,
    __req: '7',
    __fmt: '1',
    __user: '0',
  }).toString();

  const postHeaders = {
    ...fp.xhrHeaders,
    'Content-Type': 'application/x-www-form-urlencoded',
    'x-response-format': 'JSONStream',
    'x-asbd-id': '359341',
    'x-requested-with': 'XMLHttpRequest',
    origin: FB_REG_BASE,
    referer: regUrl,
    'x-fb-lsd': lsd,
  };

  const submitUrl = `${FB_REG_BASE}/reg/submit/?app_id=103&multi_step_form=1&skip_suma=0&shouldForceMTouch=1`;
  const rPost = await fetchWithJar(submitUrl, jar, {
    method: 'POST',
    body: payload,
    timeoutMs: timeoutMs + 3000,
    proxy: px,
    ipFamily,
    strictProxy,
    ua: fp.ua,
    headers: postHeaders,
    shouldAbort: opts.shouldAbort,
  });

  const body = rPost.text || '';
  const urlLow = (rPost.url || '').toLowerCase();
  trace.push(`lim-post ${rPost.status}/${body.length}B`);

  // Extract c_user from cookie jar or response body (matches bot.py)
  let uid = jar.c_user || '';
  if (!uid) {
    const mUid = body.match(/"c_user"\s*:\s*"?(\d{6,})"?/) || body.match(/"USER_ID"\s*:\s*"(\d{6,})"/);
    if (mUid && mUid[1] !== '0') {
      uid = mUid[1];
      jar.c_user = uid;
    }
  }

  // Parse BigPipe HTML + JSONStream chunks accurately
  const postSignals = extractFbResponseSignals(body);
  const interestingUri = postSignals.redirectUris.find(
    (u) => /\/(?:confirm(?:phone|email|_code)|checkpoint|recover|home\.php|welcome)/i.test(u) && !u.includes('/r.php')
  );

  // Follow explicit navigation redirect inside same sticky proxy & cookie jar if no uid yet
  let followRes = null;
  if (!uid && interestingUri) {
    try {
      const target = new URL(interestingUri, FB_REG_BASE).toString();
      followRes = await fetchWithJar(target, jar, {
        timeoutMs,
        proxy: px,
        ipFamily,
        strictProxy,
        ua: fp.ua,
        headers: { ...fp.headers, Referer: regUrl },
        shouldAbort: opts.shouldAbort,
      });
      if (jar.c_user) uid = jar.c_user;
      if (!uid) {
        const u2 = extractUidFromHtml(followRes.text, followRes.url);
        if (u2) {
          uid = u2;
          jar.c_user = u2;
        }
      }
      trace.push(`follow -> ${followRes.status} (${(followRes.url || '').split('?')[0].slice(-28)})`);
    } catch (err) {
      if (err && err.isProxyError) throw err;
    }
  }

  const ordered = orderCookies(jar);
  if (uid && !urlLow.includes('/checkpoint')) {
    return {
      result: {
        ts: Math.floor(Date.now() / 1000),
        name: identity.name,
        number: phone,
        password: pw,
        uid,
        status: 'OK',
        confirmed: true,
        printer: fp.pringer,
        cookies: ordered,
        err: '',
        fmt,
        engine: 'limited',
      },
    };
  }

  const evalBody = followRes ? followRes.text || body : body;
  const evalUrl = followRes ? followRes.url || rPost.url || '' : rPost.url || '';
  const evalUrlLow = evalUrl.toLowerCase();
  const evalSignals = followRes ? extractFbResponseSignals(evalBody) : postSignals;
  const visibleLow = evalSignals.visibleText.toLowerCase();
  const errTexts = evalSignals.errTexts;
  const errBlobLow = errTexts.join(' | ').toLowerCase();
  const errCombinedLow = `${errBlobLow}\n${visibleLow}`;

  // Check skippable dialog / anti-checkpoint skip probe
  if (cfg.skip_probe && (visibleLow.includes('skip') || visibleLow.includes('confirm'))) {
    const skippedOk = await trySkip(jar, evalSignals.decodedHtml, FB_REG_BASE, timeoutMs, px, fp);
    if (skippedOk && jar.c_user) {
      return {
        result: {
          ts: Math.floor(Date.now() / 1000),
          name: identity.name,
          number: phone,
          password: pw,
          uid: jar.c_user,
          status: 'OK',
          confirmed: true,
          printer: fp.pringer,
          cookies: orderCookies(jar),
          err: '',
          fmt,
          engine: 'limited+skip',
        },
      };
    }
  }

  // If FB created account with UID and valid xs session cookie
  if (uid && ordered.xs) {
    return {
      result: {
        ts: Math.floor(Date.now() / 1000),
        name: identity.name,
        number: phone,
        password: pw,
        uid,
        status: 'OK',
        confirmed: true,
        printer: fp.pringer,
        cookies: ordered,
        err: '',
        fmt,
        engine: 'limited',
      },
    };
  }

  // Real registration errors FIRST (prevent false CONFIRM on error responses!)
  if (
    errCombinedLow.includes('already') &&
    (errCombinedLow.includes('account') || errCombinedLow.includes('registered') || errCombinedLow.includes('used'))
  ) {
    return {
      result: {
        ts: Math.floor(Date.now() / 1000),
        name: identity.name,
        number: phone,
        password: pw,
        uid: '',
        status: 'USED',
        confirmed: false,
        printer: fp.pringer,
        cookies: ordered,
        err: errTexts[0]?.slice(0, 120) || 'Number already has an account',
        fmt,
        engine: 'limited',
      },
    };
  }
  if (
    errCombinedLow.includes('too many') ||
    errCombinedLow.includes('rate limit') ||
    errCombinedLow.includes('limit how often') ||
    errCombinedLow.includes('try again later') ||
    errCombinedLow.includes('temporarily blocked') ||
    errCombinedLow.includes('限制你在特定期間內')
  ) {
    return {
      result: {
        ts: Math.floor(Date.now() / 1000),
        name: identity.name,
        number: phone,
        password: pw,
        uid: '',
        status: 'LIMIT',
        confirmed: false,
        printer: fp.pringer,
        cookies: ordered,
        err: errTexts[0]?.slice(0, 120) || 'Rate limited by Facebook',
        fmt,
        engine: 'limited',
      },
    };
  }
  if (
    ['valid phone', 'valid number', 'valid mobile', 'invalid number', "isn't valid", 'different number', 'please enter a valid'].some((w) =>
      errCombinedLow.includes(w)
    )
  ) {
    return { retryNext: true, err: errTexts[0]?.slice(0, 100) || `invalid format (${fmt})`, html: evalBody };
  }

  // Strict CONFIRM / CHECKPOINT verification (NO false positives from raw JS/BigPipe bootloader strings!)
  const parsedOtp = readForm(evalSignals.decodedHtml, 'otp');
  const otpActionLow = (parsedOtp.action || '').toLowerCase();
  const hasRealOtpForm =
    Boolean(parsedOtp.action) &&
    !otpActionLow.includes('/reg/submit') &&
    (OTP_FIELDS.some((k) => k in parsedOtp.inputs) || /confirm(?:phone|email|_code)|checkpoint/i.test(otpActionLow));

  const confirmUrlDetected =
    interestingUri && interestingUri.startsWith('http')
      ? interestingUri
      : interestingUri
      ? new URL(interestingUri, FB_REG_BASE).toString()
      : evalUrl;

  const navigatedToCheckpoint =
    evalUrlLow.includes('/checkpoint') ||
    urlLow.includes('/checkpoint') ||
    evalSignals.redirectUris.some((u) => /\/checkpoint/i.test(u));

  const navigatedToConfirm =
    /\/confirm(?:phone|email|_code)/i.test(evalUrlLow) ||
    evalSignals.redirectUris.some((u) => /\/confirm(?:phone|email|_code)/i.test(u));

  const visibleConfirmHint =
    CONFIRM_WORDS.some((w) => visibleLow.includes(w) || errBlobLow.includes(w)) &&
    (hasRealOtpForm || navigatedToConfirm || Boolean(uid));

  const isCheckpoint =
    navigatedToCheckpoint ||
    ((visibleLow.includes('we suspended your account') || visibleLow.includes('confirm you') && visibleLow.includes('human')) &&
      (hasRealOtpForm || navigatedToCheckpoint || Boolean(uid)));

  const isConfirm = !isCheckpoint && (hasRealOtpForm || (navigatedToConfirm && visibleConfirmHint));

  if ((isConfirm || isCheckpoint) && (hasRealOtpForm || navigatedToConfirm || navigatedToCheckpoint || Boolean(uid))) {
    const stName = isCheckpoint ? 'CHECKPOINT' : 'CONFIRM';
    const pendingPayload = {
      status: stName,
      phone,
      name: identity.name,
      pass: pw,
      uid: uid || '',
      cookies: orderCookies(jar),
      action: hasRealOtpForm ? parsedOtp.action : '',
      fields: hasRealOtpForm ? Object.fromEntries(Object.entries(parsedOtp.inputs).map(([k, v]) => [k, v[1]])) : {},
      confirm_url: confirmUrlDetected,
      proxy: px || '',
      ua: fp.ua,
      pringer: fp.pringer,
      fmt,
      confirmed: false,
      createdAt: Date.now(),
      resendCount: 0,
      _lastConfirmHtml: evalBody,
    };
    return {
      result: {
        ts: Math.floor(Date.now() / 1000),
        name: identity.name,
        number: phone,
        password: pw,
        uid: uid || '',
        status: stName,
        confirmed: false,
        printer: fp.pringer,
        cookies: orderCookies(jar),
        err: errTexts[0] ? errTexts[0].slice(0, 120) : '',
        fmt,
        engine: 'limited',
        pendingPayload,
      },
    };
  }

  if (evalUrlLow.includes('login/identify')) {
    return { retryNext: true, err: 'Redirected to recover (IP/fingerprint trust)', html: evalBody };
  }
  if (Object.keys(ordered).length === 0) {
    return { retryNext: true, err: 'No cookies returned', html: evalBody };
  }

  // Last-ditch UID check via loginUid on same jar & sticky proxy
  const loggedUid = await loginUid(cleanPhone, pw, cfg, jar, px, fp);
  if (loggedUid && jar.xs) {
    return {
      result: {
        ts: Math.floor(Date.now() / 1000),
        name: identity.name,
        number: phone,
        password: pw,
        uid: loggedUid,
        status: 'OK',
        confirmed: true,
        printer: fp.pringer,
        cookies: orderCookies(jar),
        err: '',
        fmt,
        engine: 'limited+login',
      },
    };
  }

  const fbRejectedHint =
    errTexts[0] ||
    (visibleLow.includes('couldn') && visibleLow.includes('create') ? "Facebook couldn't create account on this attempt" : '') ||
    (evalUrlLow.includes('/reg/submit') ? 'Rejected on /reg/submit (no UID or confirm page)' : '') ||
    `HTTP ${rPost.status} (${trace.slice(-1)[0] || 'no uid'})`;
  return { retryNext: true, err: fbRejectedHint.slice(0, 140), html: evalBody };
}

async function runClassicSignupStep({ phone, cleanPhone, fmt, pw, identity, fp, cfg, jar, px, trace, opts }) {
  const timeoutMs = (cfg.timeout || 18) * 1000;
  const strictProxy = cfg.strict_proxy !== false;
  const tk = await harvestTokens(cfg, jar, trace, px, { shouldAbort: opts.shouldAbort, fp });
  if (!tk) {
    return { retryNext: true, err: `no token (${trace.slice(-2).join(', ') || 'blocked'})` };
  }

  const data = {};
  for (const [k, [typ, val]] of Object.entries(tk.inputs)) {
    if (typ === 'hidden' || k.toLowerCase() === 'lsd' || k.toLowerCase() === 'jazoest') {
      data[k] = val;
    }
  }
  for (const [sname, selectOpts] of Object.entries(tk.selects)) {
    const low = sname.toLowerCase();
    let want = '';
    if (low.includes('month')) want = String(identity.bm);
    else if (low.includes('day')) want = String(identity.bd);
    else if (low.includes('year')) want = String(identity.by);
    else if (low.includes('country')) want = cfg.cc;
    else if (low.includes('sex') || low.includes('gender')) want = identity.sex;
    if (!want) continue;
    const match = selectOpts.find(([v, t]) => v === want || t.trim().startsWith(want));
    if (match) data[sname] = match[0];
  }

  Object.assign(data, {
    firstname: identity.first,
    lastname: identity.last,
    reg_email__: cleanPhone,
    reg_email_confirmation__: cleanPhone,
    reg_passwd__: pw,
    sex: identity.sex,
    birthday_month: String(identity.bm),
    birthday_day: String(identity.bd),
    birthday_year: String(identity.by),
    submit: 'Sign Up',
    lsd: tk.lsd,
    jazoest: jazoest(tk.lsd),
  });
  if (tk.etok) data.e_token = tk.etok;
  if (tk.dhash) data.d_hash = tk.dhash;
  if (tk.cid) data.cid = tk.cid;
  if (tk.regInstance) data.reg_instance = tk.regInstance;
  for (const k of Object.keys(data)) {
    if (k.toLowerCase().includes('country')) data[k] = cfg.cc;
  }
  delete data.password;

  const xrPath = `/mreg${tk.qs}`;
  jar['x-referer'] = encodeURIComponent(JSON.stringify({ r: xrPath, h: xrPath, s: 'm' }));

  let bestRes = null;
  let lastErr = '';
  for (const act of tk.actions) {
    if (opts.shouldAbort && opts.shouldAbort()) return { aborted: true };
    try {
      await sleepAbort(120 + Math.floor(Math.random() * 150), opts.shouldAbort);
      const r = await fetchWithJar(act, jar, {
        method: 'POST',
        body: new URLSearchParams(data).toString(),
        timeoutMs: timeoutMs + 3000,
        proxy: px,
        ipFamily: px ? undefined : opts.ipFamily,
        strictProxy,
        shouldAbort: opts.shouldAbort,
        ua: tk.ua,
        headers: {
          Referer: `${tk.base}/reg/${tk.qs}`,
          Origin: tk.base,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      });
      trace.push(`post ${act.split('facebook.com').pop()?.slice(0, 18)} -> ${r.status}/${(r.text || '').length}B`);
      if (r.status < 400 && (r.text || '').length > 800) {
        bestRes = r;
        const visibleLow = extractVisibleText(r.text || '').toLowerCase();
        if (jar.c_user || CONFIRM_WORDS.some((w) => visibleLow.includes(w)) || ERR_WORDS.some(([p]) => visibleLow.includes(p))) {
          break;
        }
      }
      if (!bestRes) bestRes = r;
    } catch (err) {
      if (err && err.isProxyError) throw err;
      lastErr = err instanceof Error ? err.message : 'post failed';
    }
  }

  if (!bestRes) {
    return { retryNext: true, err: lastErr || 'classic post failed' };
  }

  const body = bestRes.text || '';
  const signals = extractFbResponseSignals(body);
  const visibleLow = signals.visibleText.toLowerCase();
  const rawLow = body.toLowerCase();
  const resUrlLow = (bestRes.url || '').toLowerCase();

  if (jar.c_user && !resUrlLow.includes('/checkpoint')) {
    return {
      result: {
        ts: Math.floor(Date.now() / 1000),
        name: identity.name,
        number: phone,
        password: pw,
        uid: jar.c_user,
        status: 'OK',
        confirmed: true,
        printer: fp.pringer,
        cookies: orderCookies(jar),
        err: '',
        fmt,
        engine: 'classic',
      },
    };
  }

  const parsedOtp = readForm(signals.decodedHtml, 'otp');
  const otpActionLow = (parsedOtp.action || '').toLowerCase();
  const hasRealOtpForm =
    Boolean(parsedOtp.action) &&
    !otpActionLow.includes('/reg/submit') &&
    (OTP_FIELDS.some((k) => k in parsedOtp.inputs) || /confirm(?:phone|email|_code)|checkpoint/i.test(otpActionLow));
  const navigatedToConfirm = /\/confirm(?:phone|email|_code)/i.test(resUrlLow);
  const isConfirm =
    hasRealOtpForm ||
    (navigatedToConfirm && CONFIRM_WORDS.some((w) => visibleLow.includes(w)));

  if (isConfirm && cfg.skip_probe) {
    const skippedOk = await trySkip(jar, signals.decodedHtml, tk.base, timeoutMs, px, fp);
    if (skippedOk && jar.c_user) {
      return {
        result: {
          ts: Math.floor(Date.now() / 1000),
          name: identity.name,
          number: phone,
          password: pw,
          uid: jar.c_user,
          status: 'OK',
          confirmed: true,
          printer: fp.pringer,
          cookies: orderCookies(jar),
          err: '',
          fmt,
          engine: 'classic+skip',
        },
      };
    }
  }

  if (isConfirm) {
    const pendingPayload = {
      status: 'CONFIRM',
      phone,
      name: identity.name,
      pass: pw,
      uid: jar.c_user || '',
      cookies: orderCookies(jar),
      action: hasRealOtpForm ? parsedOtp.action : '',
      fields: hasRealOtpForm ? Object.fromEntries(Object.entries(parsedOtp.inputs).map(([k, v]) => [k, v[1]])) : {},
      confirm_url: bestRes.url,
      proxy: px || '',
      ua: fp.ua,
      pringer: fp.pringer,
      fmt,
      confirmed: false,
      createdAt: Date.now(),
      resendCount: 0,
      _lastConfirmHtml: body,
    };
    return {
      result: {
        ts: Math.floor(Date.now() / 1000),
        name: identity.name,
        number: phone,
        password: pw,
        uid: jar.c_user || '',
        status: 'CONFIRM',
        confirmed: false,
        printer: fp.pringer,
        cookies: orderCookies(jar),
        err: '',
        fmt,
        engine: 'classic',
        pendingPayload,
      },
    };
  }

  for (const [phrase, st] of ERR_WORDS) {
    if (visibleLow.includes(phrase)) {
      if (st === 'BADNUM') {
        return { retryNext: true, err: `invalid format (${fmt})`, html: body };
      }
      return {
        result: {
          ts: Math.floor(Date.now() / 1000),
          name: identity.name,
          number: phone,
          password: pw,
          uid: '',
          status: st,
          confirmed: false,
          printer: fp.pringer,
          cookies: orderCookies(jar),
          err: phrase,
          fmt,
          engine: 'classic',
        },
      };
    }
  }

  const loggedUid = await loginUid(cleanPhone, pw, cfg, jar, px, fp);
  if (loggedUid && jar.xs) {
    return {
      result: {
        ts: Math.floor(Date.now() / 1000),
        name: identity.name,
        number: phone,
        password: pw,
        uid: loggedUid,
        status: 'OK',
        confirmed: true,
        printer: fp.pringer,
        cookies: orderCookies(jar),
        err: '',
        fmt,
        engine: 'classic+login',
      },
    };
  }

  if (resUrlLow.includes('/checkpoint') || (hasRealOtpForm && otpActionLow.includes('checkpoint'))) {
    const cpForm = parsedOtp;
    const pendingPayload = {
      status: 'CHECKPOINT',
      phone,
      name: identity.name,
      pass: pw,
      uid: jar.c_user || '',
      cookies: orderCookies(jar),
      action: cpForm.action,
      fields: Object.fromEntries(Object.entries(cpForm.inputs).map(([k, v]) => [k, v[1]])),
      confirm_url: bestRes.url,
      proxy: px || '',
      ua: fp.ua,
      pringer: fp.pringer,
      fmt,
      confirmed: false,
      createdAt: Date.now(),
      resendCount: 0,
      _lastConfirmHtml: body,
    };
    return {
      result: {
        ts: Math.floor(Date.now() / 1000),
        name: identity.name,
        number: phone,
        password: pw,
        uid: jar.c_user || '',
        status: 'CHECKPOINT',
        confirmed: false,
        printer: fp.pringer,
        cookies: orderCookies(jar),
        err: '',
        fmt,
        engine: 'classic',
        pendingPayload,
      },
    };
  }

  if (body.includes('reg_email__')) {
    const errs = signals.errTexts.join(' | ').slice(0, 140);
    return { retryNext: true, err: `re-render: ${errs || 'no msg'}`, html: body };
  }

  if (!tk.hasClassicForm && (tk.isCometSpa || rawLow.includes('caaregistration'))) {
    return { retryNext: true, err: `Comet SPA (${bestRes.status})`, html: body };
  }

  return { retryNext: true, err: signals.errTexts[0]?.slice(0, 120) || `HTTP ${bestRes.status} (${trace.slice(-1)[0] || 'no confirm form'})`, html: body };
}

async function runNodeAttempt(phone, pw, cfg, proxy, opts = {}) {
  const numDet = detectCountryFromNumber(`+${phone}`, cfg.cc, opts.countryHint || '') || {
    normalized: phone,
    cc: cfg.cc,
    name: opts.countryHint || getCountryInfo(cfg.cc)[0],
    iso: countryNameToIso(opts.countryHint) || getCountryInfo(cfg.cc)[1],
  };
  const autoCountry = cfg.auto_proxy_country !== false;
  const autoRefresh = cfg.auto_proxy_refresh !== false;
  const effectiveCc = autoCountry && numDet.cc ? numDet.cc : cfg.cc;
  const [fbName, fbIso] = getCountryInfo(effectiveCc);
  const effectiveName = numDet.name && numDet.name !== 'Unknown' ? numDet.name : (opts.countryHint || fbName);
  const effectiveIso = autoCountry && numDet.iso && numDet.iso !== '??' ? numDet.iso : (countryNameToIso(opts.countryHint) || fbIso);

  const identity = generateIdentity(effectiveCc);
  const fmts = numberVariants(phone, effectiveCc);
  const pool = [...(opts.proxiesPool || [])];
  if (cfg.proxy_mode === 'random') {
    for (let k = pool.length - 1; k > 0; k--) {
      const j = Math.floor(Math.random() * (k + 1));
      [pool[k], pool[j]] = [pool[j], pool[k]];
    }
  }
  const tries = Math.max(2, Math.min(12, Number(cfg.retries || 4)));
  const badProxies = opts.badProxies || new Set();
  const engineMode = cfg.engine_mode || 'hybrid';
  let lastErr = 'unknown';
  let lastFmt = fmts[0] || phone;
  let lastHtml = '';
  let lastPringer = '';

  const log = (m) => {
    if (opts.onDebug) opts.onDebug(m);
    else appendDebugLog(m);
  };

  // Optional GraphQL pre-check before wasting registration attempts (defaults to 0-proxy Direct GQL)
  if (cfg.precheck_gql !== false && !opts.skipPrecheck) {
    const useDirectGql = cfg.gql_via_direct !== false;
    const rawPrePx = useDirectGql
      ? null
      : pool.length > 0
      ? selectSmartProxy(pool, 0, badProxies, cfg.proxy_mode || 'rotate', proxy || cfg.proxy || null)
      : proxy || cfg.proxy || null;
    const preAdapted = adaptProxyForSession(rawPrePx, {
      iso: effectiveIso,
      autoCountry,
      refreshSession: autoRefresh,
    });
    let prePx = useDirectGql ? null : preAdapted.url;
    let preIsoUsed = useDirectGql ? 'DIRECT' : (preAdapted.isoApplied || effectiveIso || 'PX');
    const runPrecheck = async (proxyTarget) =>
      checkNumberGraphql(`+${phone}`, {
        cc: effectiveCc,
        proxy: proxyTarget,
        strictProxy: cfg.strict_proxy !== false,
        timeoutMs: Math.min((cfg.timeout || 18) * 1000, 10000),
        shouldAbort: opts.shouldAbort,
      });

    try {
      let gql;
      try {
        gql = await runPrecheck(prePx);
      } catch (err) {
        if (err && err.isProxyError && /407/.test(err.message || '') && rawPrePx && (preAdapted.countryInjected || preAdapted.sessionInjected)) {
          dynamicProxyTagBlacklist.add(proxyHealthKey(rawPrePx));
          prePx = rawPrePx;
          preIsoUsed = effectiveIso || 'STATIC';
          gql = await runPrecheck(rawPrePx);
        } else {
          throw err;
        }
      }
      const pxTag = prePx
        ? ` [${effectiveName} • ${preIsoUsed}${preAdapted.sessionId ? `:${preAdapted.sessionId.slice(0, 6)}` : ''}]`
        : ` [${effectiveName} • ${effectiveIso} • DirectGQL]`;
      log(`+${phone}${pxTag} GQL pre-check -> ${gql.status}${gql.nameHint ? ` (${gql.nameHint})` : ''}${gql.reason ? ` [${gql.reason}]` : ''}`);
      if (gql.status === 'taken') {
        return {
          ts: Math.floor(Date.now() / 1000),
          name: identity.name,
          number: phone,
          password: pw,
          uid: '',
          status: 'USED',
          confirmed: false,
          printer: '',
          cookies: {},
          err: `Taken (GQL${gql.nameHint ? ': ' + gql.nameHint : ''})`,
          fmt: lastFmt,
          engine: 'graphql-precheck',
          countryName: effectiveName,
          countryIso: effectiveIso,
          countryCc: effectiveCc,
          proxyIso: preIsoUsed,
          proxySession: preAdapted.sessionId || '',
        };
      }
    } catch (err) {
      if (err && err.isProxyError && rawPrePx) badProxies.add(proxyHealthKey(rawPrePx));
      log(`+${phone} [${effectiveIso}] GQL pre-check err: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }

  for (let i = 0; i < tries; i++) {
    if (opts.shouldAbort && opts.shouldAbort()) break;
    const fmt = fmts[Math.min(Math.floor(i / 2), fmts.length - 1)];
    lastFmt = fmt;
    const cleanPhone = fmt.replace(/\D/g, '');
    const fp = cfg.hbx_mode ? buildHbxFingerprint(effectiveCc) : buildFingerprint(effectiveCc);
    lastPringer = fp.pringer;

    const useLimited = engineMode === 'limited' || (engineMode === 'hybrid' && i % 2 === 0);
    // Limited engine matches bot.py: start with empty cookie jar so FB issues authentic datr/sb on warmup GET
    const jar = useLimited ? {} : parseCookieHeader(opts.baseCookiesRaw || normalizeBaseCookiesRaw(''));
    if (!useLimited) {
      jar.wd = `${fp.sw}x${fp.sh}`;
      jar.m_pixel_ratio = String(fp.dpr);
      if (cfg.fresh_id) {
        jar.sb = freshSb();
        jar.datr = randTok(12);
      }
    }

    const rawPx =
      pool.length > 0
        ? selectSmartProxy(pool, autoIpRotator.proxyPoolOffset + i, badProxies, cfg.proxy_mode || 'rotate', proxy || cfg.proxy || null)
        : proxy || cfg.proxy || null;
    // Nanosecond country switch + automatic per-attempt fresh sticky session IP
    const adaptedPx = adaptProxyForSession(rawPx, {
      iso: effectiveIso,
      autoCountry,
      refreshSession: autoRefresh,
    });
    let px = adaptedPx.url;
    let appliedIso = adaptedPx.isoApplied || effectiveIso;
    let appliedSession = adaptedPx.sessionId || '';
    const attemptIpFamily = !px && autoIpRotator.enabled ? getDirectIpFamilyForAttempt(i) : undefined;
    const trace = [];
    if (px) {
      trace.push(`px=${appliedIso}${appliedSession ? ':' + appliedSession.slice(0, 6) : ''}`);
    } else if (attemptIpFamily) {
      trace.push(`ip=v${attemptIpFamily}`);
    }

    const stepOpts = attemptIpFamily ? { ...opts, ipFamily: attemptIpFamily } : opts;
    const execStep = async (proxyTarget) =>
      useLimited
        ? runLimitedSignupStep({ phone, cleanPhone, fmt, pw, identity, fp, cfg, jar, px: proxyTarget, trace, opts: stepOpts })
        : runClassicSignupStep({ phone, cleanPhone, fmt, pw, identity, fp, cfg, jar, px: proxyTarget, trace, opts: stepOpts });

    try {
      let stepRes;
      try {
        stepRes = await execStep(px);
      } catch (err) {
        if (err && err.isProxyError && /407/.test(err.message || '') && rawPx && (adaptedPx.countryInjected || adaptedPx.sessionInjected)) {
          dynamicProxyTagBlacklist.add(proxyHealthKey(rawPx));
          px = rawPx;
          appliedIso = effectiveIso;
          appliedSession = '';
          trace.push('407-static-fallback');
          log(`+${phone} [${effectiveIso}] Proxy rejected auto-tag (407); retrying original proxy credentials`);
          stepRes = await execStep(rawPx);
        } else {
          throw err;
        }
      }

      if (stepRes.aborted) break;
      if (stepRes.result) {
        if (stepRes.result.status === 'LIMIT') {
          if (rawPx) {
            badProxies.add(proxyHealthKey(rawPx));
            recordProxyHealth(rawPx, false, 0, { err: 'FB LIMIT' });
          } else if (attemptIpFamily) {
            markDirectIpLimit(attemptIpFamily);
          }
          rotateOutboundIpState('fb-limit', pool);
          const hasAlternateRoute =
            (pool.length > 0 && badProxies.size < pool.length) ||
            (Boolean(rawPx) && autoRefresh && inspectProxyCapabilities(rawPx).supportsSession) ||
            (!rawPx && autoIpRotator.ipv6Available);
          if (hasAlternateRoute && i + 1 < tries) {
            lastErr = stepRes.result.err || 'Rate limited by Facebook';
            log(`+${phone} [${effectiveName} • ${effectiveIso}] LIMIT hit -> auto-rotated IP/Proxy, retrying (${i + 1}/${tries})...`);
            await sleepAbort(1200, opts.shouldAbort);
            continue;
          }
        }
        stepRes.result.countryName = effectiveName;
        stepRes.result.countryIso = effectiveIso;
        stepRes.result.countryCc = effectiveCc;
        stepRes.result.proxyIso = appliedIso;
        stepRes.result.proxySession = appliedSession;
        if (fp.hwFpObj) stepRes.result.hwFp = fp.hwFpObj;
        if (fp.profileLabel) stepRes.result.browserProfile = fp.profileLabel;
        if (stepRes.result.pendingPayload) {
          stepRes.result.pendingPayload.iso = effectiveIso;
          stepRes.result.pendingPayload.country = effectiveName;
          stepRes.result.pendingPayload.cc = effectiveCc;
          stepRes.result.pendingPayload.proxyIso = appliedIso;
          stepRes.result.pendingPayload.proxySession = appliedSession;
          if (!stepRes.result.pendingPayload.proxy && px) stepRes.result.pendingPayload.proxy = px;
        }
        log(`+${phone} [${effectiveName} • ${effectiveIso}] ${stepRes.result.status}${stepRes.result.uid ? ` UID=${stepRes.result.uid}` : ''} [${stepRes.result.engine}] ${trace.join(' | ')}`);
        return stepRes.result;
      }
      if (stepRes.html) lastHtml = stepRes.html.slice(0, 6000);
      lastErr = stepRes.err || 'no result';
      log(`+${phone} [${effectiveName} • ${effectiveIso}] try ${i + 1}/${tries} (${useLimited ? 'limited' : 'classic'}) [${appliedIso}${appliedSession ? `:${appliedSession.slice(0, 6)}` : ''}]: ${lastErr}`);
    } catch (err) {
      if (err && err.isProxyError && rawPx) badProxies.add(proxyHealthKey(rawPx));
      lastErr = err instanceof Error ? err.message : 'attempt error';
      log(`+${phone} [${effectiveIso}] try ${i + 1}/${tries} err: ${lastErr}`);
    }
  }

  return {
    ts: Math.floor(Date.now() / 1000),
    name: identity.name,
    number: phone,
    password: pw,
    uid: '',
    status: 'FAIL',
    confirmed: false,
    printer: lastPringer,
    cookies: {},
    err: lastErr,
    fmt: lastFmt,
    debugHtml: lastHtml,
    countryName: effectiveName,
    countryIso: effectiveIso,
    countryCc: effectiveCc,
  };
}

async function runDiagnoseFor(cfg, cookieRaw, proxyOverride) {
  const jar = parseCookieHeader(cookieRaw || normalizeBaseCookiesRaw(''));
  const trace = [];
  const px = proxyOverride !== undefined ? proxyOverride : cfg.proxy || null;
  const fp = buildFingerprint(cfg.cc);
  const fastCfg = { ...cfg, timeout: Math.min(Number(cfg.timeout || 18), 10) };

  const [tk, pr, gqlRes] = await Promise.all([
    harvestTokens(fastCfg, jar, trace, px, { fp }).catch(() => null),
    px ? testProxyTcp(px, true).catch((err) => ({ ok: false, error: err instanceof Error ? err.message : 'failed', exitIp: '', latencyMs: 0 })) : Promise.resolve(null),
    checkNumberGraphql('+8801700000001', {
      cc: cfg.cc,
      proxy: cfg.gql_via_direct !== false ? null : px,
      strictProxy: cfg.strict_proxy !== false,
      timeoutMs: 9000,
    }).catch((err) => ({ status: 'error', reason: err instanceof Error ? err.message : 'failed' })),
  ]);

  const proxyAlive = pr ? pr.ok : null;
  const proxyError = pr ? pr.error : undefined;
  const proxyExitIp = pr ? pr.exitIp || '' : '';
  const proxyLatency = pr ? pr.latencyMs || 0 : 0;
  const gqlOk = gqlRes.status === 'free' || gqlRes.status === 'taken';
  const gqlInfo = gqlRes.status === 'error'
    ? gqlRes.reason
    : `${gqlRes.status}${gqlRes.reason ? ` (${gqlRes.reason})` : ''}`;

  return {
    defaultProxy: px || '',
    proxyAlive,
    proxyError,
    proxyExitIp,
    proxyLatency,
    gqlOk,
    gqlInfo,
    pringerSample: fp.pringer,
    deviceSample: `${fp.brand} ${fp.model} (Chrome ${fp.chromeMajor})`,
    trace,
    tokenOk: Boolean(tk),
    src: tk?.src || '',
    etok: tk?.etok || '',
    dhash: tk?.dhash || '',
    lsd: tk?.lsd || '',
    cid: tk?.cid || '',
    actions: tk?.actions || [],
    fields: tk ? Object.keys(tk.inputs) : [],
    cookiesCount: Object.keys(jar).length,
  };
}

// ----------------------------------------------------------------------------
// 5b. Multi-Auth OTP API Panel Client, File Parsers (.txt/.csv/.xlsx) & OTP Extractor
// ----------------------------------------------------------------------------
function maskSecretKey(k) {
  const s = String(k || '').trim();
  if (!s) return 'NOT SET';
  if (s.length <= 6) return `${s.slice(0, 2)}***`;
  return `${s.slice(0, 4)}••••${s.slice(-3)}`;
}

function decodeXmlEntities(text) {
  return String(text || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => {
      const code = Number(d);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => {
      const code = parseInt(h, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    });
}

function _stripHtmlText(text) {
  return decodeXmlEntities(String(text || '').replace(/<[^>]+>/g, '')).trim();
}

function normalizePoolPhoneNumber(value) {
  let raw = String(value ?? '').trim();
  if (!raw) return '';
  if (/^\d+\.0+$/.test(raw)) {
    raw = raw.replace(/\.0+$/, '');
  } else if (/^[+-]?\d+(?:\.\d+)?[eE][+-]?\d+$/.test(raw)) {
    const num = Number(raw);
    if (Number.isFinite(num) && num > 0) {
      raw = num.toFixed(0);
    }
  }
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return '';
  return digits;
}

function normalizeUniquePoolNumbers(values) {
  const out = [];
  const seen = new Set();
  for (const val of values) {
    const n = normalizePoolPhoneNumber(val);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
}

function parseTxtBuffer(buf) {
  const text = Buffer.isBuffer(buf) ? buf.toString('utf-8') : String(buf || '');
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const tokens = trimmed.split(/[\s,;|]+/).map((s) => s.trim()).filter(Boolean);
    if (tokens.length <= 1) out.push(trimmed);
    else out.push(...tokens);
  }
  return out;
}

function parseCsvBuffer(buf) {
  const text = Buffer.isBuffer(buf) ? buf.toString('utf-8') : String(buf || '');
  const cells = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',' || ch === '\n' || ch === '\r' || ch === ';' || ch === '\t') {
      const val = field.trim();
      if (val) cells.push(val);
      field = '';
    } else {
      field += ch;
    }
  }
  const tail = field.trim();
  if (tail) cells.push(tail);
  return cells;
}

function parseZipEntries(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw new Error('Invalid ZIP/XLSX archive');
  }
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65558);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('ZIP End-of-Central-Directory not found');
  }
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const entries = new Map();
  let ptr = cdOffset;

  for (let idx = 0; idx < totalEntries && ptr + 46 <= buf.length; idx++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const compression = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const uncompSize = buf.readUInt32LE(ptr + 24);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localHdrOffset = buf.readUInt32LE(ptr + 42);
    const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf-8');
    ptr += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;
    if (localHdrOffset + 30 > buf.length || buf.readUInt32LE(localHdrOffset) !== 0x04034b50) continue;
    const lNameLen = buf.readUInt16LE(localHdrOffset + 26);
    const lExtraLen = buf.readUInt16LE(localHdrOffset + 28);
    const dataStart = localHdrOffset + 30 + lNameLen + lExtraLen;
    const sizeToRead = compSize || uncompSize;
    const compSlice = buf.subarray(dataStart, Math.min(buf.length, dataStart + sizeToRead));

    if (compression === 0) {
      entries.set(name, compSlice);
    } else if (compression === 8) {
      entries.set(name, zlib.inflateRawSync(compSlice));
    }
  }
  return entries;
}

function parseXlsxBuffer(buf) {
  const entries = parseZipEntries(buf);
  const sharedStrings = [];
  const ssBuf = entries.get('xl/sharedStrings.xml');
  if (ssBuf) {
    const ssXml = ssBuf.toString('utf-8');
    const siMatches = ssXml.match(/<si\b[^>]*>[\s\S]*?<\/si>/g) || [];
    for (const si of siMatches) {
      const tMatches = si.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || [];
      const joined = tMatches
        .map((tag) => decodeXmlEntities(tag.replace(/^<t\b[^>]*>/, '').replace(/<\/t>$/, '')))
        .join('');
      sharedStrings.push(joined);
    }
  }

  const sheetNames = Array.from(entries.keys())
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const values = [];
  for (const sName of sheetNames) {
    const xml = entries.get(sName).toString('utf-8');
    const cellMatches = xml.match(/<c\b[^>]*>[\s\S]*?<\/c>/g) || [];
    for (const cell of cellMatches) {
      const openTagEnd = cell.indexOf('>');
      const openTag = openTagEnd >= 0 ? cell.slice(0, openTagEnd) : '';
      const typeMatch = openTag.match(/\bt=["']([^"']+)["']/i);
      const cellType = typeMatch ? typeMatch[1] : '';

      if (cellType === 'inlineStr') {
        const tMatches = cell.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || [];
        const txt = tMatches
          .map((tag) => decodeXmlEntities(tag.replace(/^<t\b[^>]*>/, '').replace(/<\/t>$/, '')))
          .join('')
          .trim();
        if (txt) values.push(txt);
        continue;
      }

      const vMatch = cell.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
      if (!vMatch) continue;
      let raw = decodeXmlEntities(vMatch[1]).trim();
      if (!raw) continue;
      if (cellType === 's') {
        const idx = Number(raw);
        if (Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length) {
          raw = String(sharedStrings[idx] || '').trim();
        }
      }
      if (raw && raw.toLowerCase() !== 'none') {
        values.push(raw);
      }
    }
  }
  return values;
}

function extractFbOtpFromSms(msgText) {
  const raw = String(msgText || '').trim();
  if (!raw) return '';
  const patterns = [
    /\bFB[-:\s]*(\d{4,8})\b/i,
    /(?:confirmation|confirm|verification|security|login|facebook|meta|OTP|code|kode|verify|passcode|password|PIN|token)\s*(?:code|otp|pin)?(?:\s*is|\s*[:#-])+\s*(\d{4,8})\b/i,
    /(?:OTP|code|kode|verification|verify|confirm|passcode|password|PIN|token)[^\d]{0,10}(\d{4,8})/i,
    /(\d{4,8})(?:\s+is\s+your|\s+ist\s+dein|\s+es\s+tu)/i,
    /(?:code|otp|pin)\s*(?:is|=|:|-)\s*(\d{4,8})\b/i,
    /\b(\d{5,8})\b/,
    /\b(\d{4})\b/,
  ];
  for (const re of patterns) {
    const m = raw.match(re);
    if (m && m[1]) return m[1];
  }
  return '';
}

function phoneDigitsMatch(a, b) {
  const da = String(a || '').replace(/\D/g, '');
  const db = String(b || '').replace(/\D/g, '');
  if (!da || !db) return false;
  if (da === db) return true;
  if (da.length >= 8 && db.length >= 8 && da.slice(-8) === db.slice(-8)) return true;
  return da.endsWith(db) || db.endsWith(da);
}

// ----------------------------------------------------------------------------
// 5c. KUP SMS API Client (api.2oo9.cloud — Exclusive Panel for Ranges, Numbers & OTP)
// ----------------------------------------------------------------------------
const HBX_API_2OO9_BASE = 'https://api.2oo9.cloud/MXS47FLFX0U/tness/@public/api';
const HBX_API_2OO9_DEFAULT_KEY = 'MKU7HVCA4SA';

function resolveHbx2oo9Keys(settingsOrKeys) {
  const adminKeys = Array.isArray(settingsOrKeys)
    ? settingsOrKeys.map((k) => String(k || '').trim()).filter(Boolean)
    : Array.isArray(settingsOrKeys?.kupApiKeys)
    ? settingsOrKeys.kupApiKeys.map((k) => String(k || '').trim()).filter(Boolean)
    : [];
  if (adminKeys.length > 0) return adminKeys;
  const envKey = String(process.env.HBX_2OO9_API_KEY || process.env.KUP_SMS_API_KEY || '').trim();
  if (envKey) return [envKey];
  return [HBX_API_2OO9_DEFAULT_KEY];
}

async function hbx2oo9Request(endpoint, keysInput, reqOpts = {}, timeoutMs = 15000) {
  const keyList = Array.isArray(keysInput)
    ? keysInput.filter(Boolean)
    : String(keysInput || '').split(/[\r\n,\s]+/).map((s) => s.trim()).filter(Boolean);
  if (keyList.length === 0) keyList.push(HBX_API_2OO9_DEFAULT_KEY);

  let method = 'GET';
  let queryParams = null;
  let jsonBody = null;
  if (reqOpts && typeof reqOpts === 'object' && ('method' in reqOpts || 'json' in reqOpts || 'query' in reqOpts)) {
    method = String(reqOpts.method || 'GET').toUpperCase();
    queryParams = reqOpts.query || null;
    jsonBody = reqOpts.json ?? null;
  } else {
    queryParams = reqOpts;
  }

  let lastErr = 'Request failed';
  let lastStatus = 0;

  for (const apiKey of keyList) {
    const url = new URL(`${HBX_API_2OO9_BASE}${endpoint}`);
    if (queryParams && typeof queryParams === 'object') {
      for (const [k, v] of Object.entries(queryParams)) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
      }
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const headers = {
        mauthapi: apiKey,
        Accept: 'application/json, text/plain, */*',
        'Accept-Encoding': 'gzip, deflate, br',
        'User-Agent': DESKTOP_UA,
      };
      const fetchOpts = { method, headers, signal: ctrl.signal };
      if (jsonBody !== null && method !== 'GET') {
        headers['Content-Type'] = 'application/json';
        fetchOpts.body = JSON.stringify(jsonBody);
      }
      const res = await fetch(url.toString(), fetchOpts);
      clearTimeout(timer);
      lastStatus = res.status;
      const rawText = await res.text();
      let data = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = rawText;
      }

      if (res.ok && data !== null && typeof data === 'object') {
        const metaCode = Number(data?.meta?.code);
        const metaStatus = String(data?.meta?.status || '').toLowerCase();
        const msg = String(data?.message || data?.error || '').trim();
        const msgLow = msg.toLowerCase();

        if (metaCode === 2946 || metaStatus === 'not_found') {
          return {
            ok: false,
            outOfStock: true,
            status: res.status,
            metaCode,
            error: msg || 'Out of stock',
            data,
            usedKey: apiKey,
          };
        }

        if (Number.isFinite(metaCode) && metaCode !== 200) {
          lastErr = msg || `API Error (${metaCode})`;
          if (metaCode === 401 || metaCode === 403 || /invalid|expired|missing|unauth|key/i.test(msgLow)) {
            continue;
          }
          return { ok: false, status: res.status, metaCode, error: lastErr, data, usedKey: apiKey };
        }

        if (!data.meta && msgLow && (msgLow.includes('invalid') || msgLow.includes('expired') || msgLow.includes('missing') || msgLow.includes('unauth'))) {
          lastErr = msg;
          continue;
        }
        return { ok: true, status: res.status, data, usedKey: apiKey };
      }

      if (typeof data === 'object' && data !== null) {
        lastErr = String(data.message || data.error || `HTTP ${res.status}`);
      } else if (rawText) {
        lastErr = rawText.trim().slice(0, 120);
      } else {
        lastErr = `HTTP ${res.status}`;
      }
      if (res.status === 401 || res.status === 403 || /invalid|expired|unauth|key/i.test(lastErr)) {
        continue;
      }
      return { ok: false, status: lastStatus, error: lastErr, data: null };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err instanceof Error ? err.message : 'KUP SMS request failed';
    }
  }
  return { ok: false, status: lastStatus, error: lastErr, data: null };
}

function findFacebookServices(records) {
  const arr = Array.isArray(records) ? records : [];
  const fbOnly = arr.filter((r) => {
    if (!r || typeof r !== 'object') return false;
    const blob = `${r.service || ''} ${r.service_name || ''} ${r.sid || ''} ${r.name || ''} ${r.app || ''} ${r.title || ''}`.toLowerCase();
    return blob.includes('facebook') || /\bfb\b/.test(blob);
  });
  return fbOnly.length > 0 ? fbOnly : arr;
}

function formatTrafficAgo(tsMs) {
  const ts = Number(tsMs || 0);
  if (!ts || !Number.isFinite(ts)) return 'এইমাত্র';
  const diffSec = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s আগে`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m আগে`;
  return `${Math.floor(diffMin / 60)}h আগে`;
}

function getUnique2oo9Ranges(records, lastRange = '') {
  const fbRecords = findFacebookServices(records);
  const seen = new Set();
  const out = [];
  for (let idx = 0; idx < fbRecords.length; idx++) {
    const r = fbRecords[idx];
    if (!r || typeof r !== 'object') continue;
    const rangeStr = String(r.range || r.range_str || r.prefix || r.code || r.country_code || r.id || '').trim();
    const sid = String(r.sid || r.service_id || r.service || r.r_id || 'Facebook').trim();
    if (!rangeStr) continue;
    const rid = rangeStr.replace(/[xX]+$/g, '') || rangeStr;
    const cleanRange = rid.replace(/\D/g, '') || rangeStr.replace(/\D/g, '');
    const key = rangeStr;
    if (seen.has(key)) continue;
    seen.add(key);

    const det = cleanRange ? detectCountryFromNumber(`+${cleanRange}000000`, '880', r.country || r.country_name || '') : null;
    const [cNameMap, cIsoMap] = cleanRange ? getCountryInfo(cleanRange) : ['Unknown', '??'];
    const rawCName = String(r.country_name || r.country || r.r_label || '').trim();
    const countryName = rawCName || (det?.name && det.name !== 'Unknown' ? det.name : cNameMap !== 'Unknown' ? cNameMap : rangeStr);
    const countryIso = (det?.iso && det.iso !== '??' ? det.iso : null) ||
      (cIsoMap && cIsoMap !== '??' ? cIsoMap : countryNameToIso(countryName)) ||
      '??';
    const flag = isoToFlag(countryIso);
    const fbHits = Math.max(0, Number(r.fbHits || 0) || 0);
    const totalHits = Math.max(fbHits, Number(r.totalHits || 0) || 0);
    const subFbHits = Math.max(0, Number(r.subFbHits || 0) || 0);
    const lastFbAt = Number(r.lastFbAt || (fbHits > 0 ? r.last_at || r.time : 0) || 0) || 0;

    out.push({
      id: rangeStr,
      rid,
      range: rangeStr,
      clean_range: cleanRange,
      sid,
      countryName,
      countryIso,
      flag,
      label: `${flag} ${countryName} (${rangeStr})`,
      lastAt: Number(r.last_at || r.time || 0) || 0,
      lastFbAt,
      fbHits,
      totalHits,
      subFbHits,
      orderIdx: idx,
      count: r.count ?? r.available ?? r.total ?? null,
      isLast: Boolean(lastRange && lastRange === rangeStr),
    });
  }
  out.sort((a, b) => {
    if (b.fbHits !== a.fbHits) return b.fbHits - a.fbHits;
    if (b.lastFbAt !== a.lastFbAt) return b.lastFbAt - a.lastFbAt;
    if (b.subFbHits !== a.subFbHits) return b.subFbHits - a.subFbHits;
    if (b.totalHits !== a.totalHits) return b.totalHits - a.totalHits;
    return a.orderIdx - b.orderIdx;
  });
  return out;
}

async function fetch2oo9ConsoleHits(keys) {
  const res = await hbx2oo9Request('/console', keys);
  if (!res.ok) return { ok: false, error: res.error, hits: [] };
  const hits = Array.isArray(res.data?.data?.hits)
    ? res.data.data.hits
    : (Array.isArray(res.data?.hits) ? res.data.hits : []);
  return { ok: true, usedKey: res.usedKey, hits };
}

async function fetch2oo9LiveAccess(keys) {
  const [liveRes, consoleRes] = await Promise.all([
    hbx2oo9Request('/liveaccess', keys),
    fetch2oo9ConsoleHits(keys),
  ]);
  if (!liveRes.ok && !consoleRes.ok) {
    return {
      ok: false,
      error: liveRes.error || consoleRes.error,
      records: [],
      allServicesCount: 0,
      consoleTotalHits: 0,
      consoleFbHits: 0,
    };
  }

  const d = liveRes.ok ? liveRes.data : null;
  const services = Array.isArray(d?.data?.services)
    ? d.data.services
    : Array.isArray(d?.services)
    ? d.services
    : Array.isArray(d?.data)
    ? d.data
    : Array.isArray(d)
    ? d
    : [];

  // Aggregate real-time 15m traffic from /console by range
  const trafficMap = new Map();
  let consoleTotalHits = 0;
  let consoleFbHits = 0;
  const hits = consoleRes.ok ? consoleRes.hits : [];
  for (const h of hits) {
    if (!h || typeof h !== 'object') continue;
    const rangeStr = String(h.range || '').trim();
    if (!rangeStr) continue;
    const sid = String(h.sid || '').trim();
    const msg = String(h.message || '').trim();
    const hitTime = Number(h.time || 0) || 0;
    const isFb = /facebook|\bfb\b/i.test(sid) || (!sid && /facebook/i.test(msg));
    consoleTotalHits += 1;
    if (isFb) consoleFbHits += 1;

    let entry = trafficMap.get(rangeStr);
    if (!entry) {
      entry = { range: rangeStr, fbHits: 0, totalHits: 0, lastFbAt: 0, lastAt: 0 };
      trafficMap.set(rangeStr, entry);
    }
    entry.totalHits += 1;
    if (hitTime > entry.lastAt) entry.lastAt = hitTime;
    if (isFb) {
      entry.fbHits += 1;
      if (hitTime > entry.lastFbAt) entry.lastFbAt = hitTime;
    }
  }

  // First push every live Facebook OTP traffic range from /console
  const records = [];
  const fbTrafficEntries = Array.from(trafficMap.values()).filter((e) => e.fbHits > 0);
  fbTrafficEntries.sort((a, b) => (b.fbHits !== a.fbHits ? b.fbHits - a.fbHits : b.lastFbAt - a.lastFbAt));
  for (const e of fbTrafficEntries) {
    records.push({
      range: e.range,
      sid: 'Facebook',
      last_at: e.lastFbAt || e.lastAt,
      lastFbAt: e.lastFbAt,
      fbHits: e.fbHits,
      totalHits: e.totalHits,
      subFbHits: 0,
    });
  }

  // Then add /liveaccess ranges (Facebook ranges preferred; fallback to all services if no FB service exists)
  const fbServices = services.filter((svc) => svc && typeof svc === 'object' && /facebook|\bfb\b/i.test(String(svc.sid || svc.service || svc.name || '')));
  const targetServices = fbServices.length > 0 ? fbServices : (fbTrafficEntries.length > 0 ? [] : services);
  for (const svc of targetServices) {
    if (!svc || typeof svc !== 'object') continue;
    const sid = String(svc.sid || svc.service || svc.name || 'KUP').trim();
    const lastAt = Number(svc.last_at || svc.lastAt || 0) || 0;
    const svcRanges = Array.isArray(svc.ranges) && svc.ranges.length > 0
      ? svc.ranges.map((x) => String(x || '').trim()).filter(Boolean)
      : (svc.range || svc.range_str || svc.prefix ? [String(svc.range || svc.range_str || svc.prefix).trim()] : []);

    for (const rangeStr of svcRanges) {
      if (trafficMap.has(rangeStr) && trafficMap.get(rangeStr).fbHits > 0) continue;
      const prefixDigits = rangeStr.replace(/[xX]+$/g, '').replace(/\D/g, '');
      let subFbHits = 0;
      if (prefixDigits) {
        for (const te of fbTrafficEntries) {
          const teDigits = te.range.replace(/[xX]+$/g, '').replace(/\D/g, '');
          if (teDigits && teDigits !== prefixDigits && teDigits.startsWith(prefixDigits)) {
            subFbHits += te.fbHits;
          }
        }
      }
      const tInfo = trafficMap.get(rangeStr);
      records.push({
        range: rangeStr,
        sid,
        last_at: Math.max(lastAt, tInfo?.lastAt || 0),
        lastFbAt: 0,
        fbHits: 0,
        totalHits: tInfo?.totalHits || 0,
        subFbHits,
        country: svc.country || svc.country_name || '',
        count: svc.count ?? svc.available ?? null,
      });
    }
  }

  // If neither live FB console hits nor FB liveaccess ranges existed, add top console traffic ranges
  if (records.length === 0 && trafficMap.size > 0) {
    const topAll = Array.from(trafficMap.values()).sort((a, b) => b.totalHits - a.totalHits || b.lastAt - a.lastAt);
    for (const e of topAll) {
      records.push({
        range: e.range,
        sid: 'Traffic',
        last_at: e.lastAt,
        lastFbAt: 0,
        fbHits: 0,
        totalHits: e.totalHits,
        subFbHits: 0,
      });
    }
  }

  return {
    ok: true,
    usedKey: liveRes.usedKey || consoleRes.usedKey || '',
    records,
    allServicesCount: services.length,
    consoleTotalHits,
    consoleFbHits,
  };
}

async function fetch2oo9LiveNumber(keys, rangeStr = '', _sid = '') {
  const rawRange = String(rangeStr || '').trim();
  const rid = rawRange.replace(/[xX]+$/g, '') || rawRange;
  if (!rid) {
    return { ok: false, error: 'Range ID (rid) is required', number: '' };
  }
  const res = await hbx2oo9Request('/getnum', keys, { method: 'POST', json: { rid } });
  if (!res.ok) {
    return { ok: false, outOfStock: Boolean(res.outOfStock), error: res.error, number: '' };
  }
  const d = res.data;
  const payload = d?.data && typeof d.data === 'object' ? d.data : d;
  let rawNum = '';
  let country = '';
  let operator = '';
  if (typeof payload === 'string') {
    rawNum = payload;
  } else if (payload && typeof payload === 'object') {
    rawNum = payload.no_plus_number || payload.full_number || payload.number || payload.national_number || payload.phone || '';
    country = String(payload.country || '').trim();
    operator = String(payload.operator || '').trim();
  }
  const clean = String(rawNum || '').replace(/\D/g, '');
  return clean
    ? { ok: true, number: clean, country, operator, raw: d }
    : { ok: false, error: 'KUP SMS returned no number', number: '' };
}

async function fetch2oo9SuccessOtps(keys) {
  const res = await hbx2oo9Request('/success-otp', keys);
  if (!res.ok) return { ok: false, error: res.error, otps: [] };
  const d = res.data;
  const rawList = Array.isArray(d?.data?.otps)
    ? d.data.otps
    : Array.isArray(d?.otps)
    ? d.otps
    : Array.isArray(d?.data)
    ? d.data
    : Array.isArray(d)
    ? d
    : [];
  const out = [];
  for (const row of rawList) {
    if (!row || typeof row !== 'object') continue;
    const number = String(row.number || row.phone || row.phone_number || row.msisdn || '').replace(/\D/g, '');
    const message = String(row.message || row.sms || row.text || row.msg || row.body || row.otp || row.code || '').trim();
    const sender = String(row.sid || row.sender || row.cli || row.service || 'KUP-SMS').trim();
    const ts = String(row.time || row.created_at || row.createdAt || row.saved_at || '').trim();
    const code = extractFbOtpFromSms(message) || String(row.otp || row.code || '').replace(/\D/g, '');
    const id = String(row.otp_id || row.id || row._id || `${number}_${ts}_${message.slice(0, 16)}`);
    if (number && (message || code)) {
      out.push({ id, number, sender, message: message || `OTP: ${code}`, code, ts });
    }
  }
  return { ok: true, usedKey: res.usedKey, otps: out };
}

async function checkHbxRemoteStatus(keys) {
  const [liveRes, otpRes] = await Promise.all([
    fetch2oo9LiveAccess(keys),
    fetch2oo9SuccessOtps(keys),
  ]);
  const fbRanges = liveRes.ok ? getUnique2oo9Ranges(liveRes.records) : [];
  return {
    api2oo9Ok: liveRes.ok,
    api2oo9Err: liveRes.error || otpRes.error || '',
    api2oo9RangesCount: fbRanges.length,
    allServicesCount: liveRes.allServicesCount || 0,
    totalLiveRangesCount: liveRes.records.length,
    consoleTotalHits: liveRes.consoleTotalHits || 0,
    consoleFbHits: liveRes.consoleFbHits || 0,
    otpsOk: otpRes.ok,
    otpsCount: otpRes.ok ? otpRes.otps.length : 0,
    usedKey: liveRes.usedKey || otpRes.usedKey || '',
  };
}

// ----------------------------------------------------------------------------
// 6. Multi-User Telegram Bot Manager
// ----------------------------------------------------------------------------
function createStandaloneBot(botToken) {
  const DEFAULT_SETTINGS = {
    brandName: DEFAULT_BRAND_NAME,
    adminId: DEFAULT_ADMIN_ID,
    adminUsername: DEFAULT_ADMIN_USERNAME,
    ownerUrl: DEFAULT_OWNER_URL,
    channelUrl: DEFAULT_CHANNEL_URL,
    requireApproval: false,
    requireChannelJoin: false,
    maintenanceMode: false,
    defaultDailyLimit: 25,
    defaultEngineMode: 'hybrid',
    defaultPrecheckGql: true,
    shareGlobalProxies: true,
    autoIpRotate: true,
    proxyApiUrl: '',
    numberValidMinutes: 10,
    kupApiKeys: [],
    welcomeNote: `আনলিমিটেড ফেসবুক অ্যাকাউন্ট অটো ক্রিয়েট বট — আপনার নিজের কোনো কিছু করতে হবে না, সবকিছু আমাদের বট দিয়েই অটোমেটিক করতে পারবেন।`,
  };

  const MAX_NUMBER_UPLOAD_BYTES = 10 * 1024 * 1024;
  const MAX_NUMBERS_PER_UPLOAD = 100000;

  function getChannelHandle(url) {
    const raw = String(url || DEFAULT_CHANNEL_URL).trim();
    if (raw.startsWith('@')) return raw;
    const m = raw.match(/t\.me\/([A-Za-z0-9_]+)/i);
    return m ? `@${m[1]}` : raw;
  }

  function normalizeTgLink(input, fallbackUrl) {
    const raw = String(input || '').trim();
    if (!raw) return { handle: DEFAULT_ADMIN_USERNAME, url: fallbackUrl };
    if (/^https?:\/\//i.test(raw)) {
      const m = raw.match(/t\.me\/([A-Za-z0-9_]+)/i);
      return { handle: m ? `@${m[1]}` : raw, url: raw };
    }
    if (/^t\.me\//i.test(raw)) {
      const clean = raw.replace(/^t\.me\//i, '').replace(/\/+$/, '');
      return { handle: `@${clean.replace(/^@/, '')}`, url: `https://t.me/${clean.replace(/^@/, '')}` };
    }
    const clean = raw.replace(/^@/, '');
    return { handle: `@${clean}`, url: `https://t.me/${clean}` };
  }

  function isUserAdmin(user, st) {
    return Boolean(user && (user.id === st.adminId || user.id === DEFAULT_ADMIN_ID || user.role === 'admin'));
  }

  let running = false;
  let connected = false;
  let botInfo = null;
  let lastError = '';
  let startedAt = null;
  let pollAbort = null;
  let offset = 0;

  const logs = [];
  const promptSessions = new Map();
  const activeRuns = new Map();
  const batchStartLocks = new Set();
  let ipRotatorTimer = null;
  const normalizedCache = new Map();
  const normalizedFreeCache = new Map();
  const normalizedTakenCache = new Map();
  const tgRegisteredCache = new Map();
  const tgUnregisteredCache = new Map();

  const channelMemberCache = new Map();
  let settingsCache = null;
  let usersMapCache = null;
  let usersMapLastDiskWrite = 0;

  function pushBotLog(msg) {
    const line = appendDebugLog(`[TG-BOT] ${msg}`);
    logs.push(line);
    if (logs.length > 200) logs.splice(0, logs.length - 200);
    console.log(line);
  }

  function readSettings() {
    if (settingsCache) return settingsCache;
    try {
      if (fs.existsSync(FILES.botSettings)) {
        settingsCache = { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(FILES.botSettings, 'utf-8')) };
        autoIpRotator.enabled = settingsCache.autoIpRotate !== false;
        return settingsCache;
      }
    } catch {
      // ignore
    }
    settingsCache = { ...DEFAULT_SETTINGS };
    autoIpRotator.enabled = settingsCache.autoIpRotate !== false;
    return settingsCache;
  }

  function writeSettings(patch) {
    const merged = { ...readSettings(), ...patch };
    settingsCache = merged;
    autoIpRotator.enabled = merged.autoIpRotate !== false;
    fs.writeFileSync(FILES.botSettings, JSON.stringify(merged, null, 2), 'utf-8');
    setTimeout(syncToDataDb, 1000);
    return merged;
  }

  function readUsersMap() {
    if (usersMapCache) return usersMapCache;
    try {
      if (fs.existsSync(FILES.botUsers)) {
        const parsed = JSON.parse(fs.readFileSync(FILES.botUsers, 'utf-8'));
        if (parsed && typeof parsed === 'object') {
          usersMapCache = parsed;
          return usersMapCache;
        }
      }
    } catch {
      // ignore
    }
    usersMapCache = {};
    return usersMapCache;
  }

  function writeUsersMap(map) {
    usersMapCache = map;
    usersMapLastDiskWrite = Date.now();
    fs.writeFileSync(FILES.botUsers, JSON.stringify(map, null, 2), 'utf-8');
    setTimeout(syncToDataDb, 1000);
  }

  function ensureAdminSeed() {
    const st = readSettings();
    const map = readUsersMap();
    const today = new Date().toISOString().slice(0, 10);
    if (st.adminId && !map[st.adminId]) {
      map[st.adminId] = {
        id: st.adminId,
        username: st.adminUsername.replace(/^@/, ''),
        firstName: 'Admin',
        role: 'admin',
        status: 'approved',
        dailyLimit: 9999,
        usedToday: 0,
        lastResetDate: today,
        totalOk: 0,
        totalPending: 0,
        totalFail: 0,
        joinedAt: Date.now(),
        lastActiveAt: Date.now(),
      };
      writeUsersMap(map);
    }
  }
  ensureAdminSeed();

  function getUserDir(userId) {
    const uid = String(userId).trim();
    if (!/^\d{1,20}$/.test(uid)) throw new Error('Invalid Telegram user ID');
    const resolved = path.resolve(FILES.botUsersDir, uid);
    if (!resolved.startsWith(FILES.botUsersDir + path.sep)) throw new Error('Path confinement violation');
    if (!fs.existsSync(resolved)) fs.mkdirSync(resolved, { recursive: true });
    return resolved;
  }

  function getUserFiles(userId) {
    const dir = getUserDir(userId);
    return {
      config: path.join(dir, 'config.json'),
      pending: path.join(dir, 'pending.json'),
      accountsJsonl: path.join(dir, 'accounts.jsonl'),
      accountsTxt: path.join(dir, 'accounts.txt'),
      successTxt: path.join(dir, 'success.txt'),
      proxies: path.join(dir, 'proxies.txt'),
      cookies: path.join(dir, 'base_cookies.txt'),
      done: path.join(dir, 'done.txt'),
      debugLog: path.join(dir, 'debug.log'),
      debugHtml: path.join(dir, 'last_debug.html'),
    };
  }

  function appendUserLog(uid, msg) {
    try {
      const files = getUserFiles(uid);
      const ts = new Date().toISOString().replace('T', ' ').slice(11, 19);
      fs.appendFileSync(files.debugLog, `[${ts}] ${msg}\n`, 'utf-8');
    } catch {
      // ignore
    }
  }

  function readUserLogs(uid, limit = 30) {
    try {
      const files = getUserFiles(uid);
      if (!fs.existsSync(files.debugLog)) return [];
      return fs.readFileSync(files.debugLog, 'utf-8').split(/\r?\n/).filter(Boolean).slice(-limit);
    } catch {
      return [];
    }
  }

  function clearUserLogs(uid) {
    try {
      const files = getUserFiles(uid);
      fs.writeFileSync(files.debugLog, '', 'utf-8');
      if (fs.existsSync(files.debugHtml)) fs.writeFileSync(files.debugHtml, '', 'utf-8');
    } catch {
      // ignore
    }
  }

  function saveUserDebugHtml(uid, html) {
    if (!html) return;
    try {
      const files = getUserFiles(uid);
      fs.writeFileSync(files.debugHtml, html.slice(0, 12000), 'utf-8');
    } catch {
      // ignore
    }
  }

  function getOrCreateUser(tgUser) {
    const st = readSettings();
    const uid = String(tgUser.id);
    const isAdmin = uid === st.adminId;
    const today = new Date().toISOString().slice(0, 10);
    const map = readUsersMap();
    const existing = map[uid];

    if (!existing) {
      const rec = {
        id: uid,
        username: tgUser.username || '',
        firstName: tgUser.first_name || 'User',
        role: isAdmin ? 'admin' : 'user',
        status: isAdmin || !st.requireApproval ? 'approved' : 'pending',
        dailyLimit: isAdmin ? 9999 : st.defaultDailyLimit,
        usedToday: 0,
        lastResetDate: today,
        totalOk: 0,
        totalPending: 0,
        totalFail: 0,
        joinedAt: Date.now(),
        lastActiveAt: Date.now(),
      };
      map[uid] = rec;
      writeUsersMap(map);
      return rec;
    }

    const prevUsername = existing.username;
    const prevFirstName = existing.firstName;
    const prevResetDate = existing.lastResetDate;
    const prevRole = existing.role;
    const prevStatus = existing.status;

    if (tgUser.username !== undefined) existing.username = tgUser.username;
    if (tgUser.first_name) existing.firstName = tgUser.first_name;
    const now = Date.now();
    existing.lastActiveAt = now;
    if (existing.lastResetDate !== today) {
      existing.usedToday = 0;
      existing.lastResetDate = today;
    }
    if (isAdmin) {
      existing.role = 'admin';
      existing.status = 'approved';
    }
    map[uid] = existing;
    const changed =
      prevUsername !== existing.username ||
      prevFirstName !== existing.firstName ||
      prevResetDate !== existing.lastResetDate ||
      prevRole !== existing.role ||
      prevStatus !== existing.status;
    if (changed || now - usersMapLastDiskWrite > 60000) {
      writeUsersMap(map);
    }
    return existing;
  }

  function canConsumeQuota(uid, count = 1) {
    const st = readSettings();
    const uMap = readUsersMap();
    const user = uMap[uid];
    if (!user) return { ok: true, remaining: 999 };
    if (isUserAdmin(user, st)) return { ok: true, remaining: 9999 };
    const remaining = Math.max(0, (user.dailyLimit || 25) - (user.usedToday || 0));
    if (remaining < count) return { ok: false, remaining };
    return { ok: true, remaining };
  }

  function consumeQuota(uid, count = 1) {
    const uMap = readUsersMap();
    if (uMap[uid]) {
      uMap[uid].usedToday = (uMap[uid].usedToday || 0) + count;
      writeUsersMap(uMap);
    }
  }

  function getEffectiveProxyPool(uid) {
    const st = readSettings();
    const userProxies = readUserProxies(uid);
    if (userProxies.length > 0) return userProxies;
    if (st.shareGlobalProxies) return readGlobalProxies();
    return [];
  }

  function readUserConfig(uid) {
    const files = getUserFiles(uid);
    const st = readSettings();
    const base = {
      ...DEFAULT_CONFIG,
      engine_mode: st.defaultEngineMode || DEFAULT_CONFIG.engine_mode,
      precheck_gql: st.defaultPrecheckGql !== false,
    };
    try {
      if (fs.existsSync(files.config)) {
        const merged = { ...base, ...JSON.parse(fs.readFileSync(files.config, 'utf-8')) };
        merged.proxy = merged.proxy ? validateProxyUrl(merged.proxy) || '' : '';
        merged.auto_proxy_refresh = merged.auto_proxy_refresh !== false;
        merged.auto_proxy_country = merged.auto_proxy_country !== false;
        merged.proxy_saver = merged.proxy_saver !== false;
        merged.gql_via_direct = merged.gql_via_direct !== false;
        merged.checker_use_proxy = Boolean(merged.checker_use_proxy);
        const rawResend = Number(merged.auto_otp_resend);
        merged.auto_otp_resend = Number.isFinite(rawResend) ? Math.max(0, Math.min(3, Math.round(rawResend))) : 2;
        const rawPcResend = Number(merged.pc_otp_resends);
        merged.pc_otp_resends = Number.isFinite(rawPcResend) ? Math.max(1, Math.min(10, Math.round(rawPcResend))) : 3;
        merged.pc_recovery_urls = normalizePcRecoveryUrls(merged.pc_recovery_urls, { fallbackToDefaults: true });
        delete merged.fb_tools_2oo9_keys;
        merged.fb_tools_human_delay = merged.fb_tools_human_delay !== false;
        merged.fb_tools_source = '2oo9';
        return merged;
      }
    } catch {
      // ignore
    }
    return base;
  }

  function writeUserConfig(uid, patch) {
    const files = getUserFiles(uid);
    const next = { ...readUserConfig(uid), ...patch };
    fs.writeFileSync(files.config, JSON.stringify(next, null, 2), 'utf-8');
    return next;
  }

  function readUserCookies(uid) {
    const files = getUserFiles(uid);
    try {
      if (fs.existsSync(files.cookies)) {
        const raw = fs.readFileSync(files.cookies, 'utf-8').trim();
        if (raw) return normalizeBaseCookiesRaw(raw);
      }
    } catch {
      // ignore
    }
    const fresh = normalizeBaseCookiesRaw('');
    fs.writeFileSync(files.cookies, fresh, 'utf-8');
    return fresh;
  }

  function writeUserCookies(uid, raw) {
    const files = getUserFiles(uid);
    const normalized = normalizeBaseCookiesRaw(raw);
    fs.writeFileSync(files.cookies, normalized, 'utf-8');
    return normalized;
  }

  function regenUserCookies(uid) {
    const files = getUserFiles(uid);
    const fresh = normalizeBaseCookiesRaw('');
    fs.writeFileSync(files.cookies, fresh, 'utf-8');
    return fresh;
  }

  function wipeUserCookiesAndCache(uid) {
    const fresh = regenUserCookies(uid);
    clearUserDone(uid);
    clearUserLogs(uid);
    normalizedCache.delete(uid);
    normalizedFreeCache.delete(uid);
    normalizedTakenCache.delete(uid);
    const otherRunning = Array.from(activeRuns.entries()).some(([k, r]) => k !== uid && r?.running);
    if (!otherRunning) {
      gqlSessionCache = null;
      proxyHealth.clear();
      dynamicProxyTagBlacklist.clear();
    }
    return { fresh };
  }

  function wipeAllUserData(uid) {
    const res = wipeUserCookiesAndCache(uid);
    writeUserPending(uid, []);
    clearUserAccounts(uid);
    writeUserProxies(uid, []);
    promptSessions.delete(uid);
    const map = readUsersMap();
    if (map[uid]) {
      map[uid].totalPending = 0;
      writeUsersMap(map);
    }
    return res;
  }

  function readUserProxies(uid) {
    const files = getUserFiles(uid);
    try {
      if (!fs.existsSync(files.proxies)) return [];
      return parseProxyLines(fs.readFileSync(files.proxies, 'utf-8'));
    } catch {
      return [];
    }
  }

  function writeUserProxies(uid, list) {
    const files = getUserFiles(uid);
    const unique = Array.from(new Set(list.map((l) => validateProxyUrl(l) || '').filter(Boolean)));
    fs.writeFileSync(files.proxies, unique.join('\n') + (unique.length ? '\n' : ''), 'utf-8');
  }

  function readUserPending(uid) {
    const files = getUserFiles(uid);
    try {
      if (!fs.existsSync(files.pending)) return [];
      const parsed = JSON.parse(fs.readFileSync(files.pending, 'utf-8'));
      if (!Array.isArray(parsed)) return [];
      const clean = parsed.filter(
        (p) => !(p && /\/reg\/submit\//i.test(p.confirm_url || '') && !p.action && !p.uid)
      );
      if (clean.length !== parsed.length) {
        fs.writeFileSync(files.pending, JSON.stringify(clean, null, 2), 'utf-8');
      }
      return clean;
    } catch {
      return [];
    }
  }

  function writeUserPending(uid, items) {
    const files = getUserFiles(uid);
    const sanitized = (Array.isArray(items) ? items : []).map((p) => {
      if (!p || typeof p !== 'object') return p;
      const copy = { ...p };
      delete copy._lastConfirmHtml;
      return copy;
    });
    fs.writeFileSync(files.pending, JSON.stringify(sanitized, null, 2), 'utf-8');
  }

  function pushUserPending(uid, item) {
    const items = readUserPending(uid);
    if (items.some((p) => p.phone === item.phone)) return;
    items.push({ ...item, createdAt: item.createdAt || Date.now() });
    writeUserPending(uid, items);
  }

  function upsertUserPending(uid, item) {
    if (!item || !item.phone) return;
    const items = readUserPending(uid);
    const idx = items.findIndex((p) => p.phone === item.phone);
    if (idx >= 0) {
      items[idx] = { ...items[idx], ...item, createdAt: items[idx].createdAt || item.createdAt || Date.now() };
    } else {
      items.push({ ...item, createdAt: item.createdAt || Date.now() });
    }
    writeUserPending(uid, items);
  }

  function readUserDone(uid) {
    const files = getUserFiles(uid);
    try {
      if (!fs.existsSync(files.done)) return new Set();
      return new Set(fs.readFileSync(files.done, 'utf-8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
    } catch {
      return new Set();
    }
  }

  function markUserDone(uid, phone) {
    const files = getUserFiles(uid);
    fs.appendFileSync(files.done, phone + '\n', 'utf-8');
  }

  function clearUserDone(uid) {
    const files = getUserFiles(uid);
    fs.writeFileSync(files.done, '', 'utf-8');
  }

  function readUserAccounts(uid) {
    const files = getUserFiles(uid);
    try {
      if (!fs.existsSync(files.accountsJsonl)) return [];
      return fs
        .readFileSync(files.accountsJsonl, 'utf-8')
        .split(/\r?\n/)
        .filter(Boolean)
        .map((l) => {
          try {
            return JSON.parse(l);
          } catch {
            return null;
          }
        })
        .filter(Boolean)
        .reverse();
    } catch {
      return [];
    }
  }

  function clearUserAccounts(uid) {
    const files = getUserFiles(uid);
    fs.writeFileSync(files.accountsJsonl, '', 'utf-8');
    fs.writeFileSync(files.accountsTxt, '', 'utf-8');
    fs.writeFileSync(files.successTxt, '', 'utf-8');
  }

  function storeUserAccount(uid, rec) {
    const files = getUserFiles(uid);
    const pid = rec.printer || printerId();
    const cookies = orderCookies(rec.cookies || {});
    const cstr = formatCookieHeader(cookies) || '-';
    const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const txtBlock =
      `\n===== ${stamp} =====\n` +
      `NAME    : ${rec.name}\n` +
      `NUMBER  : +${rec.phone}\n` +
      `PASSWORD: ${rec.pass}\n` +
      `UID     : ${rec.uid || ''}\n` +
      `STATUS  : ${rec.status}\n` +
      `PRINTER : ${pid}\n` +
      (rec.engine ? `ENGINE  : ${rec.engine}\n` : '') +
      `COOKIE  : ${cstr}\n` +
      (rec.err ? `ERR     : ${rec.err}\n` : '');
    fs.appendFileSync(files.accountsTxt, txtBlock, 'utf-8');

    const obj = {
      ts: Math.floor(Date.now() / 1000),
      name: rec.name,
      number: rec.phone,
      password: rec.pass,
      uid: rec.uid || '',
      status: rec.status,
      confirmed: Boolean(rec.confirmed),
      printer: pid,
      engine: rec.engine || '',
      cookies,
      err: rec.err || '',
    };
    fs.appendFileSync(files.accountsJsonl, JSON.stringify(obj) + '\n', 'utf-8');

    if (rec.status === 'OK' && rec.uid && rec.pass) {
      let exists = false;
      try {
        if (fs.existsSync(files.successTxt)) {
          exists = fs.readFileSync(files.successTxt, 'utf-8').split(/\r?\n/).some((l) => l.split('|', 1)[0].trim() === rec.uid);
        }
      } catch {
        exists = false;
      }
      if (!exists) fs.appendFileSync(files.successTxt, `${rec.uid}|${rec.pass}\n`, 'utf-8');
    }
    setTimeout(syncToDataDb, 2000);
  }

  let tgRateLimitUntil = 0;
  const lastChatEditAt = new Map();

  async function tgCurlPostJson(url, bodyStr, timeoutMs, signal) {
    const maxSec = Math.max(5, Math.ceil(timeoutMs / 1000));
    return await new Promise((resolve, reject) => {
      const args = [
        '-sS',
        '--http1.1',
        '--connect-timeout',
        '6',
        '--max-time',
        String(maxSec),
        '-H',
        'Content-Type: application/json',
        '--data-binary',
        '@- ',
        url,
      ];
      args[args.length - 2] = '@-';
      const child = spawn('curl', args, { shell: false });
      const outChunks = [];
      const errChunks = [];
      let settled = false;
      const hardKill = setTimeout(() => {
        if (!settled) {
          try { child.kill('SIGKILL'); } catch { /* ignore */ }
        }
      }, timeoutMs + 6000);
      const onAbort = () => {
        try { child.kill('SIGKILL'); } catch { /* ignore */ }
      };
      if (signal) {
        if (signal.aborted) {
          clearTimeout(hardKill);
          onAbort();
          return reject(new Error('Aborted'));
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }
      child.stdin.on('error', () => { /* ignore EPIPE */ });
      child.stdout.on('data', (c) => outChunks.push(c));
      child.stderr.on('data', (c) => errChunks.push(c));
      child.on('error', (err) => {
        settled = true;
        clearTimeout(hardKill);
        if (signal) signal.removeEventListener('abort', onAbort);
        reject(err);
      });
      child.on('close', (code) => {
        settled = true;
        clearTimeout(hardKill);
        if (signal) signal.removeEventListener('abort', onAbort);
        const raw = Buffer.concat(outChunks).toString('utf-8').trim();
        if (raw) {
          try {
            return resolve(JSON.parse(raw));
          } catch {
            // fall through
          }
        }
        const errMsg = Buffer.concat(errChunks).toString('utf-8').trim();
        reject(new Error(errMsg || `curl exit ${code}`));
      });
      child.stdin.write(bodyStr);
      child.stdin.end();
    });
  }

  async function tgCall(method, payload = {}, signal, opts = {}) {
    const url = `https://api.telegram.org/bot${botToken}/${method}`;
    const bodyStr = JSON.stringify(payload);
    const timeoutMs = method === 'getUpdates' ? 40000 : 18000;
    const maxAttempts = opts.noRetry || method === 'getUpdates' || method === 'answerCallbackQuery' ? 1 : 2;

    if (opts.noRetry && tgRateLimitUntil > Date.now()) {
      return { ok: false, error_code: 429, description: 'Rate-limit cooldown active' };
    }

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        let data;
        try {
          data = await tgCurlPostJson(url, bodyStr, timeoutMs, signal);
        } catch (curlErr) {
          if (curlErr && curlErr.code === 'ENOENT') {
            const reqSignal = signal || AbortSignal.timeout(timeoutMs);
            const res = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: bodyStr,
              signal: reqSignal,
            });
            data = await res.json();
          } else {
            throw curlErr;
          }
        }

        if (!data.ok && data.error_code === 429) {
          const retryAfter = Number(data?.parameters?.retry_after || 15);
          tgRateLimitUntil = Math.max(tgRateLimitUntil, Date.now() + (retryAfter + 1) * 1000);
          if (!opts.noRetry && attempt + 1 < maxAttempts && retryAfter <= 12) {
            await new Promise((r) => setTimeout(r, (retryAfter + 1) * 1000));
            continue;
          }
        }
        return data;
      } catch (err) {
        if (attempt + 1 >= maxAttempts) {
          return { ok: false, description: err instanceof Error ? err.message : 'Network error' };
        }
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
      }
    }
    return { ok: false, description: 'Max retries exceeded' };
  }

  const btnOk = (text, callback_data) => ({ text, callback_data, style: 'success' });
  const btnBad = (text, callback_data) => ({ text, callback_data, style: 'danger' });
  const btnNav = (text, callback_data) => ({ text, callback_data, style: 'primary' });
  const btnUrl = (text, url, style = 'primary') => ({ text, url, style });

  function stripMarkupStyles(replyMarkup) {
    if (!replyMarkup) return undefined;
    if (Array.isArray(replyMarkup.inline_keyboard)) {
      return {
        ...replyMarkup,
        inline_keyboard: replyMarkup.inline_keyboard.map((row) =>
          row.map((btn) => {
            const copy = { ...btn };
            delete copy.style;
            return copy;
          })
        ),
      };
    }
    return replyMarkup;
  }

  function renderProgressBar(done, total, width = 10) {
    const safeTotal = Math.max(1, Number(total) || 1);
    const ratio = Math.max(0, Math.min(1, (Number(done) || 0) / safeTotal));
    const filled = Math.round(ratio * width);
    const pct = Math.round(ratio * 100);
    return `${'█'.repeat(filled)}${'░'.repeat(width - filled)} ${pct}%`;
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${h}h ${m}m ${r}s`;
    if (m > 0) return `${m}m ${r}s`;
    return `${r}s`;
  }

  const DIVIDER = `━━━━━━━━━━━━━━━━━━━━`;

  function isHtmlParseError(res) {
    const desc = String(res?.description || '').toLowerCase();
    return Number(res?.error_code) === 400 && (desc.includes('parse') || desc.includes('entity') || desc.includes('tag') || desc.includes('unsupported'));
  }

  async function sendMessage(chatId, text, replyMarkup, opts = {}) {
    const body = text.length > 4000 ? text.slice(0, 3990) + '...' : text;
    let activeMarkup = replyMarkup;
    let res = await tgCall('sendMessage', {
      chat_id: chatId,
      text: body,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...(activeMarkup ? { reply_markup: activeMarkup } : {}),
    }, undefined, opts);
    if (!res.ok && String(res.description || '').toLowerCase().includes('style') && activeMarkup) {
      activeMarkup = stripMarkupStyles(activeMarkup);
      res = await tgCall('sendMessage', {
        chat_id: chatId,
        text: body,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: activeMarkup,
      }, undefined, opts);
    }
    if (!res.ok && isHtmlParseError(res)) {
      pushBotLog(`[TG-SEND-HTML-FALLBACK] chatId ${chatId}: ${res.description || 'failed'}`);
      res = await tgCall('sendMessage', {
        chat_id: chatId,
        text: body.replace(/<[^>]+>/g, ''),
        disable_web_page_preview: true,
        ...(activeMarkup ? { reply_markup: stripMarkupStyles(activeMarkup) } : {}),
      }, undefined, opts);
    }
    if (!res.ok && res.error_code !== 429) {
      pushBotLog(`[TG-SEND-FAILED] chatId ${chatId}: ${res.description || 'unknown'}`);
    }
    return res;
  }

  async function editMessage(chatId, messageId, text, replyMarkup, opts = {}) {
    if (opts.throttle) {
      if (tgRateLimitUntil > Date.now()) return { ok: true, skipped: true };
      const now = Date.now();
      const prev = lastChatEditAt.get(String(chatId)) || 0;
      if (now - prev < (opts.minIntervalMs || 2500)) return { ok: true, skipped: true };
      lastChatEditAt.set(String(chatId), now);
    }
    const body = text.length > 4000 ? text.slice(0, 3990) + '...' : text;
    let activeMarkup = replyMarkup;
    let res = await tgCall('editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      text: body,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...(activeMarkup ? { reply_markup: activeMarkup } : {}),
    }, undefined, opts);
    if (!res.ok && String(res.description || '').toLowerCase().includes('style') && activeMarkup) {
      activeMarkup = stripMarkupStyles(activeMarkup);
      res = await tgCall('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text: body,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: activeMarkup,
      }, undefined, opts);
    }
    if (!res.ok && isHtmlParseError(res)) {
      res = await tgCall('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text: body.replace(/<[^>]+>/g, ''),
        disable_web_page_preview: true,
        ...(activeMarkup ? { reply_markup: stripMarkupStyles(activeMarkup) } : {}),
      }, undefined, opts);
    }
    if (!res.ok && String(res.description || '').includes('message is not modified')) {
      return { ok: true };
    }
    if (!res.ok && res.error_code !== 429 && !opts.noRetry) {
      pushBotLog(`[TG-EDIT-FAILED] msg ${messageId}: ${res.description || 'unknown'}`);
    }
    return res;
  }

  async function sendDocumentText(chatId, filename, content, caption = '') {
    const safeName = String(filename || 'export.txt').replace(/[^a-zA-Z0-9._-]/g, '_');
    const url = `https://api.telegram.org/bot${botToken}/sendDocument`;
    try {
      const okCurl = await new Promise((resolve) => {
        const args = [
          '-sS',
          '--http1.1',
          '--connect-timeout',
          '6',
          '--max-time',
          '25',
          '-F',
          `chat_id=${String(chatId)}`,
          ...(caption ? ['-F', `caption=${String(caption).slice(0, 900)}`] : []),
          '-F',
          `document=@-;filename=${safeName};type=text/plain`,
          url,
        ];
        const child = spawn('curl', args, { shell: false });
        const chunks = [];
        child.stdout.on('data', (c) => chunks.push(c));
        child.on('error', () => resolve(null));
        child.on('close', () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf-8').trim() || '{}');
            resolve(parsed);
          } catch {
            resolve({ ok: false });
          }
        });
        child.stdin.write(String(content ?? ''));
        child.stdin.end();
      });
      if (okCurl !== null) return okCurl;
    } catch {
      // fall through to fetch
    }
    try {
      const form = new FormData();
      form.append('chat_id', String(chatId));
      if (caption) form.append('caption', String(caption).slice(0, 900));
      form.append('document', new Blob([String(content ?? '')], { type: 'text/plain;charset=utf-8' }), safeName);
      const r = await fetch(url, { method: 'POST', body: form, signal: AbortSignal.timeout(25000) });
      return await r.json();
    } catch (err) {
      return { ok: false, description: err instanceof Error ? err.message : 'sendDocument failed' };
    }
  }

  async function tgDownloadFileBuffer(filePath) {
    const url = `https://api.telegram.org/file/bot${botToken}/${filePath}`;
    try {
      return await new Promise((resolve, reject) => {
        const args = ['-sS', '--http1.1', '--connect-timeout', '6', '--max-time', '35', url];
        const child = spawn('curl', args, { shell: false });
        const chunks = [];
        const errChunks = [];
        child.stdout.on('data', (c) => chunks.push(c));
        child.stderr.on('data', (c) => errChunks.push(c));
        child.on('error', (err) => reject(err));
        child.on('close', (code) => {
          if (code === 0) resolve(Buffer.concat(chunks));
          else reject(new Error(Buffer.concat(errChunks).toString('utf-8').trim() || `curl exit ${code}`));
        });
      });
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        const resp = await fetch(url, { signal: AbortSignal.timeout(30000) });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return Buffer.from(await resp.arrayBuffer());
      }
      throw err;
    }
  }

  async function tgDownloadFileText(filePath) {
    const buf = await tgDownloadFileBuffer(filePath);
    return buf.toString('utf-8');
  }

  async function checkChannelMembership(uid, st) {
    if (!st.requireChannelJoin) return { ok: true };
    const handle = getChannelHandle(st.channelUrl);
    if (!handle || !handle.startsWith('@')) return { ok: true };
    const cacheKey = `${uid}:${handle}`;
    const cached = channelMemberCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < 60000) {
      return cached.val;
    }
    const res = await tgCall('getChatMember', { chat_id: handle, user_id: Number(uid) || uid });
    if (!res.ok || !res.result) {
      // Fail-open if bot is not yet admin in the channel so users are not soft-locked
      const failOpen = { ok: true, warning: res.description || 'Cannot query channel membership' };
      channelMemberCache.set(cacheKey, { ts: Date.now(), val: failOpen });
      return failOpen;
    }
    const status = String(res.result.status || '').toLowerCase();
    const joined = ['member', 'administrator', 'creator', 'restricted'].includes(status);
    const out = { ok: joined, status };
    if (joined) channelMemberCache.set(cacheKey, { ts: Date.now(), val: out });
    return out;
  }

  function buildMainMenuKb(uid, isAdmin, stInput) {
    const run = activeRuns.get(uid);
    const rows = [
      [btnOk('🛠 FB Tools', 'menu:fb_tools'), btnNav('🔍 FB check', 'menu:fb_check')],
      [btnNav('🎧 সাপোর্ট', 'menu:support')],
    ];
    if (isAdmin) rows.push([btnNav('👑 Admin Panel', 'admin:home')]);
    if (run?.running) rows.push([btnBad('🛑 চলমান কাজ বন্ধ করুন', 'menu:stop')]);
    return { inline_keyboard: rows };
  }

  function buildHomeText(user, cfg, st) {
    const readyCnt = readUserAccounts(user.id).filter((a) => a.status === 'OK').length;
    const run = activeRuns.get(user.id);
    const runnerLine = run?.running
      ? `\n⚡ <b>কাজ চলছে:</b> <code>${run.completed}/${run.total}</code>`
      : '';

    return [
      `✦ <b>UNLIMITED FB AUTO CREATE BOT</b> ✦`,
      DIVIDER,
      `👋 স্বাগতম, <b>${escapeHtml(user.firstName)}</b>!`,
      ``,
      `<blockquote>🚀 <b>আনলিমিটেড ফেসবুক অ্যাকাউন্ট অটো ক্রিয়েট বট</b>\n✨ আপনার নিজের কোনো কিছু করতে হবে না—নাম্বার, লাইভ ট্রাফিক ও OTP ভেরিফাই সবকিছু আমাদের বট দিয়েই অটোমেটিক করতে পারবেন।</blockquote>`,
      ``,
      `✅ <b>রেডি অ্যাকাউন্ট:</b> <code>${readyCnt}</code>টি${runnerLine}`,
      `👇 শুরু করতে নিচের <b>🛠 FB Tools</b> বাটনে চাপুন।`,
    ].join('\n');
  }

  async function renderHome(chatId, tgUser, editMsgId) {
    const st = readSettings();
    const user = getOrCreateUser(tgUser);
    const isAdmin = isUserAdmin(user, st);

    if (st.maintenanceMode && !isAdmin) {
      const maintText = [
        `🛠 <b>${escapeHtml(st.brandName || DEFAULT_BRAND_NAME)} • MAINTENANCE MODE</b>`,
        DIVIDER,
        `The bot is currently undergoing scheduled maintenance by the administrator.`,
        `Please check our official channel for live updates.`,
        ``,
        `👑 <b>Owner:</b> ${escapeHtml(st.adminUsername)}`,
        `📢 <b>Channel:</b> ${escapeHtml(st.channelUrl || DEFAULT_CHANNEL_URL)}`,
      ].join('\n');
      const maintKb = {
        inline_keyboard: [
          [btnNav('🎧 সাপোর্ট', 'menu:support')],
          [btnOk('🔄 Check Status', 'menu:home')],
        ],
      };
      if (editMsgId) await editMessage(chatId, editMsgId, maintText, maintKb);
      else await sendMessage(chatId, maintText, maintKb);
      return;
    }

    if (user.status === 'blocked') {
      const blockedText = [
        `🚫 <b>${escapeHtml(st.brandName || DEFAULT_BRAND_NAME)} • ACCESS RESTRICTED</b>`,
        DIVIDER,
        `Your Telegram account (<code>${escapeHtml(user.id)}</code>) is currently blocked.`,
        ``,
        `<blockquote>📩 Contact Owner: ${escapeHtml(st.adminUsername)}</blockquote>`,
      ].join('\n');
      const blkKb = {
        inline_keyboard: [
          [btnNav('🎧 সাপোর্ট', 'menu:support')],
        ],
      };
      if (editMsgId) await editMessage(chatId, editMsgId, blockedText, blkKb);
      else await sendMessage(chatId, blockedText, blkKb);
      return;
    }

    if (!isAdmin && st.requireChannelJoin) {
      const ch = await checkChannelMembership(user.id, st);
      if (!ch.ok) {
        const joinText = [
          `📢 <b>${escapeHtml(st.brandName || DEFAULT_BRAND_NAME)} • CHANNEL VERIFICATION</b>`,
          DIVIDER,
          `To use <b>${escapeHtml(st.brandName || DEFAULT_BRAND_NAME)} Bot</b>, please join our official Telegram channel first:`,
          ``,
          `🔗 <b>Channel:</b> ${escapeHtml(st.channelUrl || DEFAULT_CHANNEL_URL)}`,
          `👑 <b>Owner:</b> ${escapeHtml(st.adminUsername)}`,
        ].join('\n');
        const joinKb = {
          inline_keyboard: [
            [btnUrl('📢 Join Official Channel', st.channelUrl || DEFAULT_CHANNEL_URL, 'primary')],
            [btnOk('✅ I Joined • Verify Now', 'menu:home')],
          ],
        };
        if (editMsgId) await editMessage(chatId, editMsgId, joinText, joinKb);
        else await sendMessage(chatId, joinText, joinKb);
        return;
      }
    }

    if (user.status !== 'approved' && !isAdmin) {
      const waitText = [
        `⏳ <b>${escapeHtml(st.brandName || DEFAULT_BRAND_NAME)} • APPROVAL REQUIRED</b>`,
        DIVIDER,
        `🆔 <b>Telegram ID:</b> <code>${escapeHtml(user.id)}</code>`,
        `📌 <b>Status:</b> 🟡 Pending Admin Verification`,
        `👑 <b>Owner Contact:</b> ${escapeHtml(st.adminUsername)}`,
        `📢 <b>Channel:</b> ${escapeHtml(st.channelUrl || DEFAULT_CHANNEL_URL)}`,
        ``,
        `<blockquote>🔔 The administrator has been notified. Tap <b>Check Approval</b> below once your access is granted.</blockquote>`,
      ].join('\n');
      const kb = {
        inline_keyboard: [
          [btnOk('🔄 Check Approval Status', 'menu:home')],
          [btnNav('🎧 সাপোর্ট', 'menu:support')],
        ],
      };
      if (editMsgId) {
        await editMessage(chatId, editMsgId, waitText, kb);
      } else {
        await sendMessage(chatId, waitText, kb);
        pushBotLog(`New pending user request: ${user.id} (@${user.username || 'none'})`);
        await sendMessage(
          st.adminId,
          [
            `🔔 <b>NEW BOT ACCESS REQUEST</b>`,
            DIVIDER,
            `👤 <b>Name:</b> ${escapeHtml(user.firstName)}`,
            `🔗 <b>Username:</b> @${escapeHtml(user.username || 'none')}`,
            `🆔 <b>User ID:</b> <code>${escapeHtml(user.id)}</code>`,
          ].join('\n'),
          {
            inline_keyboard: [
              [
                btnOk('✅ Approve User', `admin:approve:${user.id}`),
                btnBad('🚫 Block User', `admin:block:${user.id}`),
              ],
            ],
          }
        );
      }
      return;
    }

    const cfg = readUserConfig(user.id);
    const text = buildHomeText(user, cfg, st);
    const kb = buildMainMenuKb(user.id, isAdmin, st);
    if (editMsgId) await editMessage(chatId, editMsgId, text, kb);
    else await sendMessage(chatId, text, kb);
  }

  async function renderSupportMenu(chatId, uid, editMsgId) {
    const st = readSettings();
    const text = [
      `🎧 <b>সাপোর্ট ও অফিসিয়াল চ্যানেল</b>`,
      DIVIDER,
      `আপনার যেকোনো সমস্যা, সাহায্য বা নতুন আপডেটের জন্য নিচে যোগাযোগ করুন:`,
      ``,
      `👨‍💻 <b>Owner Support:</b> @CODINGJAMES_X`,
      `📢 <b>Update Channel:</b> @EarnAirdropX`,
      ``,
      `<i>নিচের যেকোনো বাটনে ক্লিক করে সরাসরি যোগাযোগ বা চ্যানেলে জয়েন করুন।</i>`,
    ].join('\n');

    const kb = {
      inline_keyboard: [
        [
          btnUrl('👨‍💻 Owner Support', st.ownerUrl || DEFAULT_OWNER_URL, 'success'),
          btnUrl('📢 Update Channel', st.channelUrl || DEFAULT_CHANNEL_URL, 'primary'),
        ],
        [btnNav('⬅️ মেইন মেনুতে ফিরুন', 'menu:home')],
      ],
    };

    if (editMsgId) await editMessage(chatId, editMsgId, text, kb);
    else await sendMessage(chatId, text, kb);
  }

  async function renderAccountsMenu(chatId, uid, filter = 'ready', editMsgId) {
    const accounts = readUserAccounts(uid);
    const okOnly = accounts.filter((a) => a.status === 'OK');
    const cfCnt = accounts.filter((a) => a.status === 'CONFIRM' || a.status === 'CHECKPOINT').length;
    const failOnly = accounts.filter((a) => !['OK', 'CONFIRM', 'CHECKPOINT'].includes(a.status));

    const list = filter === 'ready' ? okOnly : filter === 'failed' ? failOnly : accounts;
    const title = filter === 'ready' ? 'রেডি অ্যাকাউন্টস' : filter === 'failed' ? 'ব্যর্থ / ব্যবহৃত নাম্বার' : 'সব লগ';

    const lines = [
      `📦 <b>তৈরি হওয়া অ্যাকাউন্ট • ${title}</b>`,
      DIVIDER,
      `📊 মোট: <code>${accounts.length}</code>  •  ✅ রেডি: <code>${okOnly.length}</code>  •  🔐 পেন্ডিং OTP: <code>${cfCnt}</code>  •  ❌ ব্যর্থ: <code>${failOnly.length}</code>`,
      `নিচের বাটন থেকে <code>.txt</code> বা <code>.csv</code> ফাইলে অ্যাকাউন্ট ডাউনলোড করতে পারবেন:`,
      ``,
    ];
    list.slice(0, 10).forEach((a, i) => {
      if (a.status === 'OK') {
        lines.push(`${i + 1}. ✅ <code>${escapeHtml(a.uid || '-')}|${escapeHtml(a.password)}</code> (+${escapeHtml(a.number)})`);
      } else {
        const errInfo = a.err ? ` — <i>${escapeHtml(a.err.slice(0, 48))}</i>` : '';
        lines.push(`${i + 1}. <b>[${escapeHtml(a.status)}]</b> +${escapeHtml(a.number)}${errInfo}`);
      }
    });
    if (list.length === 0) lines.push('<i>এই তালিকায় এখনো কোনো তথ্য নেই।</i>');

    const kb = {
      inline_keyboard: [
        [
          btnOk(`${filter === 'ready' ? '● ' : ''}✅ রেডি (${okOnly.length})`, 'accounts:view:ready'),
          btnBad(`${filter === 'failed' ? '● ' : ''}❌ ব্যর্থ (${failOnly.length})`, 'accounts:view:failed'),
          btnNav(`${filter === 'all' ? '● ' : ''}📜 সবগুলো (${accounts.length})`, 'accounts:view:all'),
        ],
        [
          btnOk('📄 রেডি আইডি (.txt)', 'accounts:txt'),
          btnOk('📋 UID|Pass|Cookies ফাইল', 'accounts:uidpasscookies'),
        ],
        [
          btnNav('📊 এক্সেল/CSV ডাউনলোড', 'accounts:csv'),
          btnNav('📋 লগইন শীট CSV', 'accounts:loginsheet'),
        ],
        [
          btnNav('📝 সম্পূর্ণ লগ (.txt)', 'accounts:fulltxt'),
          btnNav('🔍 শেষ অ্যাকাউন্টের কুকি', 'accounts:lastcookie'),
        ],
        [
          btnBad('🧹 তালিকা মুছুন', 'accounts:clearconfirm'),
          btnNav('⬅️ মেইন মেনু', 'menu:home'),
        ],
      ],
    };

    if (editMsgId) await editMessage(chatId, editMsgId, lines.join('\n'), kb);
    else await sendMessage(chatId, lines.join('\n'), kb);
  }

  // ── FB TOOLS (KUP SMS EXCLUSIVE: RANGES + NUMBERS + LIVE OTP WATCHER) ─────
  const fbTools2oo9RangeCache = new Map();
  const fbToolsLastBatchConfig = new Map();
  const fbToolsWatchAbort = new Map();

  function resolveFbToolsPassword(cfg) {
    return String(cfg?.fb_tools_password || cfg?.password || '').trim();
  }

  function resolveFbTools2oo9Keys(_cfg) {
    return resolveHbx2oo9Keys(readSettings());
  }

  async function renderFbToolsMenu(chatId, uid, editMsgId) {
    const cfg = readUserConfig(uid);
    const savedPw = resolveFbToolsPassword(cfg);
    const pwBadge = savedPw && savedPw.length >= 6
      ? `🟢 সেট আছে (<code>${escapeHtml(savedPw.length > 4 ? `${savedPw.slice(0, 2)}${'*'.repeat(savedPw.length - 4)}${savedPw.slice(-2)}` : '****')}</code>)`
      : `🔴 <b>সেট করা নেই</b>`;
    const humanDelayOn = cfg.fb_tools_human_delay !== false;
    const run = activeRuns.get(uid);
    const lines = [
      `✦ <b>FB TOOLS • AUTO ACCOUNT CREATOR</b> ✦`,
      DIVIDER,
      `<blockquote>✨ আপনার নিজের কোনো ঝামেলা নেই—লাইভ ট্রাফিক থেকে নাম্বার ও OTP ভেরিফাই সব অটোমেটিক হবে।</blockquote>`,
      ``,
      `🔥 <b>লাইভ ট্রাফিক:</b> ${cfg.fb_tools_2oo9_range ? `★ <code>${escapeHtml(cfg.fb_tools_2oo9_range_label || cfg.fb_tools_2oo9_range)}</code>` : '<i>সিলেক্ট করা নেই</i>'}`,
      `🔐 <b>পাসওয়ার্ড:</b> ${pwBadge}  •  ⏱ <b>স্পিড:</b> ${humanDelayOn ? '🟢 অটো' : '⚡ ফাস্ট'}`,
    ];

    if (run?.running) {
      lines.push(`⚡ <b>চলমান কাজ:</b> <code>${run.completed}/${run.total}</code> (✅ তৈরি: ${run.okCount} • 🔐 অপেক্ষা: ${run.pendingCount})`);
    }

    const rows = [
      [btnOk('🚀 ১. অ্যাকাউন্ট তৈরি শুরু করুন', 'fbtools:start_flow')],
      [btnOk('🔥 ২. লাইভ ট্রাফিক দেখুন (KUP SMS)', 'fbtools:pick_target')],
      [
        btnNav(savedPw ? '🔑 ৩. পাসওয়ার্ড বদলান' : '🔑 ৩. পাসওয়ার্ড সেট করুন', 'fbtools:setpw'),
        btnNav('👁 ৪. পাসওয়ার্ড দেখুন', 'fbtools:viewpw'),
      ],
      [btnNav('📡 ৫. KUP SMS সার্ভার স্ট্যাটাস', 'fbtools:server_status')],
      [
        humanDelayOn ? btnOk('⏱ Human Delay: চালু', 'fbtools:toggle_delay') : btnBad('⏱ Human Delay: বন্ধ', 'fbtools:toggle_delay'),
        btnOk('🔄 রিফ্রেশ', 'menu:fb_tools'),
      ],
    ];

    if (run?.running) {
      rows.push([btnBad('🛑 চলমান কাজ বন্ধ করুন', 'menu:stop')]);
    }
    rows.push([btnNav('⬅️ মেইন মেনুতে ফিরুন', 'menu:home')]);

    const kb = { inline_keyboard: rows };
    const txt = lines.join('\n');
    if (editMsgId) await editMessage(chatId, editMsgId, txt, kb);
    else await sendMessage(chatId, txt, kb);
  }

  async function renderFbToolsCountPicker(chatId, uid, editMsgId) {
    const cfg = readUserConfig(uid);
    const savedPw = resolveFbToolsPassword(cfg);
    if (!savedPw || savedPw.length < 6) {
      const msg = '⚠️ <b>আগে পাসওয়ার্ড সেট করুন!</b>\nঅ্যাকাউন্ট তৈরির জন্য কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড সেট করতে হবে।';
      const kb = { inline_keyboard: [[btnOk('🔑 পাসওয়ার্ড সেট করুন', 'fbtools:setpw')], [btnNav('⬅️ FB Tools মেনু', 'menu:fb_tools')]] };
      if (editMsgId) await editMessage(chatId, editMsgId, msg, kb);
      else await sendMessage(chatId, msg, kb);
      return;
    }

    if (!cfg.fb_tools_2oo9_range) {
      await renderFbTools2oo9Ranges(chatId, uid, 0, false, editMsgId);
      return;
    }
    const targetDesc = `★ ${cfg.fb_tools_2oo9_range_label || cfg.fb_tools_2oo9_range}`;

    const txt = [
      `📊 <b>একসাথে কতটি অ্যাকাউন্ট তৈরি করবেন? (MAX 15)</b>`,
      DIVIDER,
      `📡 <b>প্যানেল:</b> <code>KUP SMS (api.2oo9.cloud)</code>`,
      `🌐 <b>সিলেক্টেড রেঞ্জ / দেশ:</b> <b>${escapeHtml(targetDesc)}</b>`,
      `🔐 <b>পাসওয়ার্ড:</b> <code>${escapeHtml(savedPw)}</code>`,
      ``,
      `নিচের প্রিসেট বা কাস্টম সংখ্যা থেকে বেছে নিন:`,
    ].join('\n');

    const kb = {
      inline_keyboard: [
        [btnOk('1️⃣ ১টি অ্যাকাউন্ট (BASIC)', 'fbtools:start:1')],
        [btnOk('2️⃣ ২টি অ্যাকাউন্ট (STANDARD)', 'fbtools:start:2')],
        [btnOk('3️⃣ ৩টি অ্যাকাউন্ট (MEDIUM)', 'fbtools:start:3')],
        [btnOk('4️⃣ ৪টি অ্যাকাউন্ট (HIGH)', 'fbtools:start:4')],
        [btnOk('5️⃣ ৫টি অ্যাকাউন্ট (MAX LIMIT)', 'fbtools:start:5')],
        [btnNav('🔢 নিজের মতো সংখ্যা লিখুন (১–১৫)', 'fbtools:custom_count')],
        [btnNav('🌐 দেশ / রেঞ্জ বদলান', 'fbtools:pick_target'), btnNav('🔙 FB Tools মেনু', 'menu:fb_tools')],
      ],
    };
    if (editMsgId) await editMessage(chatId, editMsgId, txt, kb);
    else await sendMessage(chatId, txt, kb);
  }

  async function renderFbToolsServerStatus(chatId, uid, editMsgId) {
    const cfg = readUserConfig(uid);
    const st = readSettings();
    const keys = resolveFbTools2oo9Keys(cfg);
    const res = await checkHbxRemoteStatus(keys);
    const globalProxies = readGlobalProxies();
    const exitIpLabel = autoIpRotator.currentExitIp || 'Detecting...';
    const routeLabel = globalProxies.length > 0
      ? `Proxy Pool (${globalProxies.length}টি)`
      : (autoIpRotator.ipv6Available ? `Dual-Stack Direct (IPv${autoIpRotator.ipFamily})` : `Cloud IPv4 (${exitIpLabel})`);

    const lines = [
      `📡 <b>KUP SMS প্যানেল লাইভ স্ট্যাটাস</b>`,
      DIVIDER,
      `🔌 <b>KUP SMS সার্ভার:</b> ${res.api2oo9Ok ? `🟢 <b>CONNECTED</b> (<code>${res.api2oo9RangesCount}</code>টি ট্রাফিক রেঞ্জ • মোট <code>${res.allServicesCount}</code> সার্ভিস)` : `🔴 <b>${escapeHtml(res.api2oo9Err || 'Disconnected')}</b>`}`,
      `🔥 <b>লাইভ ট্রাফিক (১৫মি.):</b> <code>${res.consoleFbHits}</code>টি FB OTP (মোট <code>${res.consoleTotalHits}</code> হিট)`,
      `📩 <b>OTP রিসিভার:</b> ${res.otpsOk ? `🟢 <b>READY</b> (সাম্প্রতিক <code>${res.otpsCount}</code>টি OTP)` : `🔴 <b>${escapeHtml(res.api2oo9Err || 'Error')}</b>`}`,
      `🔄 <b>১-মি. অটো IP রোটেশন:</b> ${st.autoIpRotate !== false ? `🟢 <b>চালু</b> (সাইকেল <code>${autoIpRotator.cycleStep}/${autoIpRotator.cycleMax}</code>)` : '🔴 <b>বন্ধ</b>'}`,
      `🌐 <b>আউটবাউন্ড রুট / IP:</b> <code>${escapeHtml(routeLabel)}</code> • <code>${escapeHtml(exitIpLabel)}</code>`,
      `📢 <b>অফিশিয়াল চ্যানেল:</b> ${escapeHtml(st.channelUrl || DEFAULT_CHANNEL_URL)}`,
    ].filter(Boolean);

    const kb = {
      inline_keyboard: [
        [btnOk('🔄 আবার চেক করুন', 'fbtools:server_status'), btnNav('🔥 লাইভ ট্রাফিক দেখুন', 'fbtools:pick_target')],
        [btnNav('🔙 FB Tools মেনু', 'menu:fb_tools')],
      ],
    };
    if (editMsgId) await editMessage(chatId, editMsgId, lines.join('\n'), kb);
    else await sendMessage(chatId, lines.join('\n'), kb);
  }

  async function renderFbTools2oo9Ranges(chatId, uid, page = 0, forceRefresh = false, editMsgId) {
    const cfg = readUserConfig(uid);
    const keys = resolveFbTools2oo9Keys(cfg);

    let cached = fbTools2oo9RangeCache.get(uid);
    if (!cached || forceRefresh || Date.now() - cached.ts > 5000) {
      const live = await fetch2oo9LiveAccess(keys);
      const ranges = live.ok ? getUnique2oo9Ranges(live.records, cfg.fb_tools_2oo9_range || '') : [];
      if (!live.ok || ranges.length === 0) {
        const errMsg = live.error || 'No active Facebook traffic returned by KUP SMS';
        const kb = {
          inline_keyboard: [
            [btnOk('🔄 আবার চেষ্টা করুন', 'fbtools:2oo9_ranges_ref:0'), btnNav('🔙 FB Tools মেনু', 'menu:fb_tools')],
          ],
        };
        const msg = [
          `⚠️ <b>KUP SMS থেকে এখন কোনো Facebook ট্রাফিক পাওয়া যায়নি</b>`,
          DIVIDER,
          `কারণ: <code>${escapeHtml(errMsg)}</code>`,
          ``,
          `💡 <b>সমাধান:</b> কিছুক্ষণ পর <b>🔄 আবার চেষ্টা করুন</b> চাপুন অথবা অ্যাডমিনকে জানান।`,
        ].join('\n');
        if (editMsgId) await editMessage(chatId, editMsgId, msg, kb);
        else await sendMessage(chatId, msg, kb);
        return;
      }
      cached = {
        ts: Date.now(),
        ranges,
        consoleTotalHits: live.consoleTotalHits || 0,
        consoleFbHits: live.consoleFbHits || 0,
      };
      fbTools2oo9RangeCache.set(uid, cached);
    } else {
      cached.ranges = cached.ranges.map((r) => ({ ...r, isLast: Boolean(cfg.fb_tools_2oo9_range && r.id === cfg.fb_tools_2oo9_range) }));
    }

    const perPage = 8;
    const totalPages = Math.max(1, Math.ceil(cached.ranges.length / perPage));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const slice = cached.ranges.slice(safePage * perPage, safePage * perPage + perPage);

    const rows = [];
    const hotCount = cached.ranges.filter((r) => r.fbHits > 0).length;
    const lines = [
      `🔥 <b>KUP SMS — লাইভ FACEBOOK ট্রাফিক (${hotCount > 0 ? `${hotCount} হট` : `${cached.ranges.length} অ্যাক্টিভ`})</b>`,
      DIVIDER,
      `📡 <b>১৫ মি. লাইভ ফিড:</b> <code>${cached.consoleTotalHits || 0}</code> মোট হিট  •  📘 <b>FB OTP:</b> <code>${cached.consoleFbHits || 0}</code>টি`,
      `<i>যেগুলোতে Facebook OTP সর্বোচ্চ বেশি সেগুলো সবার উপরে রয়েছে:</i>`,
      ``,
    ];
    slice.forEach((r, idx) => {
      const globalIdx = safePage * perPage + idx;
      const num = globalIdx + 1;
      const isSel = cfg.fb_tools_2oo9_range === r.id;
      const heat = r.fbHits >= 5 ? '🔥' : r.fbHits >= 2 ? '⚡' : r.fbHits >= 1 ? '🟢' : '⚪';
      const trafficTag = r.fbHits > 0
        ? `<b>${r.fbHits} FB OTP</b> (${escapeHtml(formatTrafficAgo(r.lastFbAt))})`
        : (r.subFbHits > 0
          ? `<i>সাব-ট্রাফিক ${r.subFbHits} FB OTP</i>`
          : (r.totalHits > 0 ? `<i>${r.totalHits} অন্যান্য হিট</i>` : `<i>লাইভ অ্যাক্টিভ</i>`));
      lines.push(`${heat} ${isSel ? '★' : ''}<code>[${num}]</code> ${r.flag} <b>${escapeHtml(r.countryName)}</b> — <code>${escapeHtml(r.range)}</code> • ${trafficTag}`);
      const btnTraffic = r.fbHits > 0 ? `${r.fbHits} FB OTP • ` : '';
      rows.push([
        (isSel ? btnOk : r.fbHits >= 2 ? btnOk : btnNav)(
          `${heat} ${isSel ? '★ ' : ''}${r.flag} ${r.countryName.slice(0, 12)} • ${btnTraffic}${r.range.slice(0, 15)}`,
          `fbtools:pick2oo9:${safePage}:${globalIdx}`
        ),
      ]);
    });

    if (totalPages > 1) {
      const nav = [];
      if (safePage > 0) nav.push(btnNav('◀️ আগের পেজ', `fbtools:2oo9_ranges:${safePage - 1}`));
      nav.push(btnNav(`${safePage + 1}/${totalPages}`, `fbtools:2oo9_ranges:${safePage}`));
      if (safePage + 1 < totalPages) nav.push(btnNav('পরের পেজ ▶️', `fbtools:2oo9_ranges:${safePage + 1}`));
      rows.push(nav);
    }
    rows.push([
      btnOk('🔄 লাইভ ট্রাফিক রিফ্রেশ', `fbtools:2oo9_ranges_ref:${safePage}`),
      btnNav('🔙 FB Tools মেনু', 'menu:fb_tools'),
    ]);

    const kb = { inline_keyboard: rows };
    const txt = lines.join('\n');
    if (editMsgId) await editMessage(chatId, editMsgId, txt, kb);
    else await sendMessage(chatId, txt, kb);
  }

  async function runFbToolsMultiOtpWatcher(chatId, user, accounts, cfg) {
    const keys2oo9 = resolveFbTools2oo9Keys(cfg);
    if (!keys2oo9 || keys2oo9.length === 0) {
      return { otpsReceived: 0, verifiedCount: 0, stopped: false };
    }

    const st = readSettings();
    const timeoutMs = Math.min(20 * 60000, Math.max(2 * 60000, (Number(st.numberValidMinutes) || 20) * 60000));
    const started = Date.now();
    const seenKeys = new Set();
    const userCookie = readUserCookies(user.id);
    const uidKey = String(user.id);
    fbToolsWatchAbort.set(uidKey, false);

    // Pre-seed existing historical KUP SMS OTPs so old hits never trigger falsely
    const pre2 = await fetch2oo9SuccessOtps(keys2oo9);
    if (pre2.ok) {
      for (const row of pre2.otps) {
        seenKeys.add(`2O:${row.id}`);
      }
    }

    const animFrames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
    let checks = 0;
    let totalOtps = 0;
    let verifiedCount = 0;
    let latestOtp = null;
    const otpHistory = [];

    const fmtClock = (ms) => {
      const s = Math.max(0, Math.floor(ms / 1000));
      return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    };

    const buildWatchText = (statusMsg) => {
      const elapsed = Date.now() - started;
      const remaining = Math.max(0, timeoutMs - elapsed);
      const pct = Math.min(100, Math.floor((elapsed / timeoutMs) * 100));
      const frame = animFrames[checks % animFrames.length];
      const rows = accounts.map((a, idx) => {
        const icon = a.created ? '✔' : (a.pendingItem ? '🔐' : '✘');
        const badge = a.otpCount > 0 ? `🟢 <b>${a.otpCount} OTP</b>` : '⚪ <i>waiting</i>';
        const lastCode = a.otps.length > 0 ? ` [<code>${escapeHtml(a.otps[a.otps.length - 1].code || 'SMS')}</code>]` : '';
        return `${idx + 1}. ${icon} <code>+${escapeHtml(a.number)}</code> ${a.uid && a.uid !== '—' ? `(<code>${escapeHtml(a.uid)}</code>)` : ''} • ${badge}${lastCode}`;
      });
      const lines = [
        `👁 <b>KUP SMS LIVE OTP WATCHER · ${accounts.length}টি নাম্বার</b>`,
        DIVIDER,
        `${frame} <i>${escapeHtml(statusMsg)}</i>`,
        `📊 PROGRESS <code>[${renderProgressBar(pct, 100, 12)}]</code> <code>${pct}%</code> • ⏰ <code>${fmtClock(remaining)}</code>`,
        `⏳ Checks: <code>${checks}</code>  •  📩 মোট OTP: <code>${totalOtps}</code>  •  ✅ ভেরিফাইড: <code>${verifiedCount}</code>`,
        ``,
        `<b>✦ SUCCESSFULLY CREATED NUMBERS ✦</b>`,
        ...rows,
      ];
      if (latestOtp) {
        lines.push(
          ``,
          `⚡ <b>NEW OTP RECEIVED!</b>`,
          `<blockquote>📱 <b>+${escapeHtml(latestOtp.number)}</b>  •  🌐 <code>${escapeHtml(latestOtp.sender)}</code>\n🔑 <b>Code:</b> <code>${escapeHtml(latestOtp.code || 'N/A')}</code>\n💬 <code>${escapeHtml(latestOtp.msg.slice(0, 110))}</code></blockquote>`
        );
      }
      if (otpHistory.length > 0) {
        lines.push(``, `<b>── OTP HISTORY (সর্বশেষ ${Math.min(5, otpHistory.length)}টি) ──</b>`);
        for (const h of otpHistory.slice(-5).reverse()) {
          lines.push(`• <code>+${escapeHtml(h.number)}</code> → 🔑 <code>${escapeHtml(h.code || 'SMS')}</code> (${escapeHtml(h.sender)})`);
        }
      }
      return lines.join('\n');
    };

    const watchRes = await sendMessage(chatId, buildWatchText('KUP SMS থেকে সবগুলো নাম্বারের OTP লাইভ চেক করা হচ্ছে...'), {
      inline_keyboard: [[btnBad('🛑 OTP ওয়াচার বন্ধ করুন', 'fbtools:stop_watch')]],
    });
    const watchMsgId = watchRes.ok ? watchRes.result?.message_id : null;

    while (!fbToolsWatchAbort.get(uidKey)) {
      const elapsed = Date.now() - started;
      if (elapsed >= timeoutMs) break;
      checks += 1;

      const allPendingVerified = accounts.every((a) => !a.pendingItem && a.otpCount > 0);
      if (allPendingVerified && accounts.some((a) => a.created)) {
        break;
      }

      const incoming = [];
      const res2 = await fetch2oo9SuccessOtps(keys2oo9);
      if (res2.ok) {
        for (const row of res2.otps) {
          const k = `2O:${row.id}`;
          if (seenKeys.has(k)) continue;
          incoming.push({ key: k, number: row.number, sender: row.sender || 'KUP-SMS', message: row.message });
        }
      }

      let gotNew = false;
      for (const sms of incoming) {
        const acc = accounts.find((a) => phoneDigitsMatch(sms.number, a.number));
        if (!acc) continue;
        seenKeys.add(sms.key);
        const code = extractFbOtpFromSms(sms.message);
        const entry = { number: acc.number, sender: sms.sender, msg: sms.message, code };
        acc.otps.push(entry);
        acc.otpCount += 1;
        otpHistory.push(entry);
        totalOtps += 1;
        latestOtp = entry;
        gotNew = true;

        if (acc.pendingItem && code) {
          try {
            const cRes = await performOtpConfirm({ ...acc.pendingItem }, code, cfg, userCookie);
            if (cRes.status === 'OK') {
              acc.created = true;
              acc.uid = cRes.uid || acc.uid;
              acc.cookie = formatCookieHeader(cRes.cookies || {});
              acc.pendingItem = null;
              verifiedCount += 1;
              storeUserAccount(user.id, {
                name: acc.name,
                phone: acc.number,
                pass: acc.password,
                uid: acc.uid,
                status: 'OK',
                confirmed: true,
                engine: 'kup-fbtools',
                cookies: cRes.cookies || {},
              });
              writeUserPending(user.id, readUserPending(user.id).filter((p) => p.phone !== acc.number));
              const uMap = readUsersMap();
              if (uMap[user.id]) {
                uMap[user.id].totalOk += 1;
                writeUsersMap(uMap);
              }
              await sendMessage(
                chatId,
                [
                  `✅ <b>KUP FB TOOLS — OTP ভেরিফাই সফল!</b>`,
                  DIVIDER,
                  `👤 <b>নাম:</b> ${escapeHtml(acc.name)}`,
                  `🆔 <b>UID:</b> <code>${escapeHtml(acc.uid)}</code>  •  🔑 <b>OTP:</b> <code>${escapeHtml(code)}</code>`,
                  `📱 <b>নাম্বার:</b> <code>+${escapeHtml(acc.number)}</code>  •  🔒 <b>পাসওয়ার্ড:</b> <code>${escapeHtml(acc.password)}</code>`,
                  acc.hwFp ? `🧬 <b>Hardware FP:</b> <code>MAC ${escapeHtml(acc.hwFp.macAddress)}</code> • <code>${escapeHtml(acc.hwFp.webglVendor)}</code> • <code>${escapeHtml(acc.hwFp.screenResolution)}</code>` : '',
                  `<blockquote>🍪 <code>${escapeHtml(acc.cookie.slice(0, 320))}${acc.cookie.length > 320 ? '...' : ''}</code></blockquote>`,
                ].filter(Boolean).join('\n'),
                { inline_keyboard: [[btnOk('📦 তৈরি হওয়া অ্যাকাউন্টস', 'menu:accounts')]] }
              );
            } else if (cRes.status === 'RETRY') {
              acc.pendingItem = cRes.item;
              upsertUserPending(user.id, cRes.item);
            }
          } catch {
            // keep watching
          }
        }
      }

      if (watchMsgId) {
        await editMessage(
          chatId,
          watchMsgId,
          buildWatchText(gotNew ? 'KUP SMS থেকে নতুন OTP এসেছে!' : 'KUP SMS থেকে OTP স্ক্যান চলছে...'),
          { inline_keyboard: [[btnBad('🛑 OTP ওয়াচার বন্ধ করুন', 'fbtools:stop_watch')]] },
          { throttle: true, noRetry: true, minIntervalMs: gotNew ? 1000 : 3000 }
        );
      }

      if (accounts.length > 0 && accounts.every((a) => a.created && !a.pendingItem && a.otpCount > 0)) {
        break;
      }

      await new Promise((r) => setTimeout(r, 2500));
    }

    const stopped = Boolean(fbToolsWatchAbort.get(uidKey));
    fbToolsWatchAbort.delete(uidKey);
    if (watchMsgId) {
      await editMessage(
        chatId,
        watchMsgId,
        buildWatchText(stopped ? 'ইউজার OTP ওয়াচার বন্ধ করেছেন।' : 'OTP ওয়াচার সম্পন্ন হয়েছে।'),
        { inline_keyboard: [[btnOk('📦 অ্যাকাউন্টস', 'menu:accounts'), btnNav('🛠 FB Tools মেনু', 'menu:fb_tools')]] }
      );
    }
    return { otpsReceived: totalOtps, verifiedCount, stopped };
  }

  async function startFbToolsBatch(chatId, user, opts = {}) {
    const existing = activeRuns.get(user.id);
    if (existing?.running || batchStartLocks.has(user.id)) {
      await sendMessage(chatId, '⚠️ আগে থেকে একটি কাজ চলছে। নতুন কাজ শুরুর আগে সেটি বন্ধ করুন।', {
        inline_keyboard: [[btnBad('🛑 চলমান কাজ বন্ধ করুন', 'menu:stop'), btnNav('⬅️ FB Tools', 'menu:fb_tools')]],
      });
      return;
    }
    batchStartLocks.add(user.id);

    let runState;
    try {
      const cfg = readUserConfig(user.id);
      const password = resolveFbToolsPassword(cfg);
      if (!password || password.length < 6) {
        await sendMessage(chatId, '⚠️ আগে কমপক্ষে ৬ অক্ষরের একটি পাসওয়ার্ড সেট করুন।', {
          inline_keyboard: [[btnOk('🔑 পাসওয়ার্ড সেট করুন', 'fbtools:setpw'), btnNav('⬅️ FB Tools', 'menu:fb_tools')]],
        });
        return;
      }

      const keys2oo9 = resolveFbTools2oo9Keys(cfg);
      const rangeId = opts.rangeId || cfg.fb_tools_2oo9_range || '';
      const rangeLabel = opts.rangeLabel || cfg.fb_tools_2oo9_range_label || rangeId;
      const rangeSid = opts.sid || cfg.fb_tools_2oo9_sid || 'Facebook';

      if (!rangeId) {
        await sendMessage(chatId, '⚠️ আগে KUP SMS থেকে একটি দেশ / রেঞ্জ বাছাই করুন।', {
          inline_keyboard: [[btnOk('🌐 দেশ / রেঞ্জ বাছাই করুন', 'fbtools:2oo9_ranges:0'), btnNav('⬅️ FB Tools', 'menu:fb_tools')]],
        });
        return;
      }
      const probe = await fetch2oo9LiveAccess(keys2oo9);
      if (!probe.ok) {
        await sendMessage(
          chatId,
          `❌ <b>KUP SMS API কানেকশন ব্যর্থ:</b> <code>${escapeHtml(probe.error || 'Key Error')}</code>\nঅ্যাডমিন প্যানেল থেকে সঠিক KUP API Key সেট করুন অথবা পরে চেষ্টা করুন।`,
          { inline_keyboard: [[btnNav('⬅️ FB Tools', 'menu:fb_tools')]] }
        );
        return;
      }

      const totalTarget = Math.max(1, Math.min(15, Number(opts.count) || 1));

      const quota = canConsumeQuota(user.id, totalTarget);
      if (!quota.ok) {
        await sendMessage(
          chatId,
          `⛔ আপনার আজকের লিমিট শেষ! বাকি আছে: <code>${quota.remaining}</code>টি।`,
          { inline_keyboard: [[btnNav('⬅️ FB Tools', 'menu:fb_tools')]] }
        );
        return;
      }

      fbToolsLastBatchConfig.set(user.id, {
        source: '2oo9',
        count: totalTarget,
        rangeId,
        rangeLabel,
        sid: rangeSid,
      });

      runState = {
        running: true,
        abortRequested: false,
        total: totalTarget,
        completed: 0,
        okCount: 0,
        pendingCount: 0,
        failCount: 0,
        currentNumber: null,
        startedAt: Date.now(),
      };
      activeRuns.set(user.id, runState);
    } finally {
      batchStartLocks.delete(user.id);
    }

    const cfg = readUserConfig(user.id);
    const password = resolveFbToolsPassword(cfg);
    const keys2oo9 = resolveFbTools2oo9Keys(cfg);
    const rangeId = opts.rangeId || cfg.fb_tools_2oo9_range || '';
    const rangeLabel = opts.rangeLabel || cfg.fb_tools_2oo9_range_label || rangeId;
    const rangeSid = opts.sid || cfg.fb_tools_2oo9_sid || 'Facebook';
    const totalTarget = runState.total;
    const srcBanner = rangeLabel || rangeId;

    const progRes = await sendMessage(
      chatId,
      [
        `🛠 <b>KUP FB TOOLS • ${totalTarget}টি অ্যাকাউন্ট তৈরি হচ্ছে</b>`,
        DIVIDER,
        `📡 <b>প্যানেল / রেঞ্জ:</b> <code>KUP SMS • ${escapeHtml(srcBanner)}</code>`,
        `📊 PROGRESS <code>[${renderProgressBar(0, totalTarget)}]</code> (<code>0/${totalTarget}</code>)`,
        `🔎 KUP SMS থেকে নাম্বার আনা হচ্ছে এবং <b>GQL Free-Check + Hardware FP</b> দিয়ে তৈরি শুরু হচ্ছে...`,
      ].join('\n'),
      { inline_keyboard: [[btnBad('🛑 কাজ বন্ধ করুন', 'menu:stop')]] }
    );
    const progMsgId = progRes.ok ? progRes.result?.message_id : null;

    pushBotLog(`User ${user.id} started KUP FB Tools batch (${totalTarget}, range=${rangeId})`);
    appendUserLog(user.id, `KUP FB TOOLS STARTED: ${totalTarget} account(s), range=${rangeId}`);

    (async () => {
      try {
        const proxyPool = getEffectiveProxyPool(user.id);
        const userBaseCookie = readUserCookies(user.id);
        const badProxies = new Set();
        const usedNumbers = new Set();
        const accounts = [];

        const updateBatchProgress = async (statusLine, force = false) => {
          if (!progMsgId) return;
          await editMessage(
            chatId,
            progMsgId,
            [
              `🛠 <b>KUP FB TOOLS • অটো অ্যাকাউন্ট ক্রিয়েটর</b>`,
              DIVIDER,
              statusLine,
              `📊 PROGRESS <code>[${renderProgressBar(runState.completed, totalTarget)}]</code> (<code>${runState.completed}/${totalTarget}</code>)`,
              `✅ তৈরি: <code>${runState.okCount}</code>  •  🔐 OTP অপেক্ষা: <code>${runState.pendingCount}</code>  •  ❌ ব্যর্থ: <code>${runState.failCount}</code>`,
            ].join('\n'),
            { inline_keyboard: [[btnBad('🛑 কাজ বন্ধ করুন', 'menu:stop')]] },
            { throttle: true, noRetry: true, minIntervalMs: force ? 900 : 2200 }
          );
        };

        const acquireFreeNumber = async (slotIdx) => {
          const maxSearch = 15;
          let stockMisses = 0;
          for (let attempt = 1; attempt <= maxSearch && !runState.abortRequested; attempt++) {
            const gRes = await fetch2oo9LiveNumber(keys2oo9, rangeId, rangeSid);
            if (!gRes.ok || !gRes.number) {
              appendUserLog(user.id, `KUP /getnum retry (${attempt}): ${gRes.error || 'empty'}`);
              if (gRes.outOfStock) {
                stockMisses += 1;
                if (stockMisses >= 3) {
                  await updateBatchProgress(`⚠️ KUP SMS রেঞ্জ <code>${escapeHtml(rangeId)}</code> এখন আউট অব স্টক (Out of stock)।`, true);
                  return null;
                }
              }
              await sleepAbort(650, () => runState.abortRequested);
              continue;
            }
            stockMisses = 0;
            if (usedNumbers.has(gRes.number)) {
              appendUserLog(user.id, `KUP duplicate skipped: +${gRes.number}`);
              await sleepAbort(450, () => runState.abortRequested);
              continue;
            }
            const candidate = gRes.number;
            usedNumbers.add(candidate);

            await updateBatchProgress(
              `🔍 <b>[${slotIdx}/${totalTarget}] নাম্বার চেক (${attempt}/${maxSearch}):</b> <code>+${escapeHtml(candidate)}</code> → Facebook আছে কিনা যাচাই...`,
              attempt === 1
            );

            const det = detectCountryFromNumber(`+${candidate}`, cfg.cc, gRes.country || '');
            const px = cfg.gql_via_direct !== false && proxyPool.length === 0
              ? null
              : (proxyPool.length > 0 ? selectSmartProxy(proxyPool, autoIpRotator.proxyPoolOffset + attempt, badProxies, cfg.proxy_mode || 'rotate', cfg.proxy || null) : cfg.proxy || null);
            let gql;
            try {
              gql = await checkNumberGraphql(`+${candidate}`, {
                cc: det?.cc || cfg.cc,
                proxy: px,
                ipFamily: px ? undefined : (autoIpRotator.enabled ? getDirectIpFamilyForAttempt(attempt) : undefined),
                strictProxy: cfg.strict_proxy !== false,
                timeoutMs: 9000,
                shouldAbort: () => runState.abortRequested,
              });
            } catch {
              gql = { status: 'unknown' };
            }

            if (gql.status === 'free') {
              return { number: candidate, countryHint: gRes.country || det?.name || '', det };
            }

            appendUserLog(user.id, `FB TOOLS GQL ${gql.status.toUpperCase()} +${candidate} -> skipping`);
            await sleepAbort(450, () => runState.abortRequested);
          }
          return null;
        };

        for (let i = 1; i <= totalTarget && !runState.abortRequested; i++) {
          const picked = await acquireFreeNumber(i);
          if (!picked) {
            await updateBatchProgress(`⚠️ #${i}/${totalTarget} এর জন্য KUP SMS রেঞ্জ থেকে আর ফ্রি নাম্বার পাওয়া যায়নি।`, true);
            break;
          }

          const fullNum = picked.number;
          runState.currentNumber = fullNum;
          const countryHint = picked.countryHint || picked.det?.name || '';
          const px = proxyPool.length > 0 ? selectSmartProxy(proxyPool, autoIpRotator.proxyPoolOffset + i, badProxies, cfg.proxy_mode || 'rotate', cfg.proxy || null) : cfg.proxy || null;

          await updateBatchProgress(
            `⚡ <b>তৈরি হচ্ছে #${i}/${totalTarget}:</b> <code>+${escapeHtml(fullNum)}</code> [${isoToFlag(picked.det?.iso)} <b>${escapeHtml(picked.det?.iso || 'AUTO')}</b>] via <b>KUP FB Engine</b>...`,
            true
          );

          const hbxCfg = {
            ...cfg,
            engine_mode: 'limited',
            precheck_gql: false,
            hbx_mode: true,
            human_delay: cfg.fb_tools_human_delay !== false,
          };
          const res = await runNodeAttempt(fullNum, password, hbxCfg, px, {
            baseCookiesRaw: userBaseCookie,
            shouldAbort: () => runState.abortRequested,
            proxiesPool: proxyPool,
            badProxies,
            skipPrecheck: true,
            countryHint,
            onDebug: (m) => appendUserLog(user.id, m),
          });

          runState.completed += 1;
          consumeQuota(user.id, 1);
          markUserDone(user.id, fullNum);
          if (res.debugHtml) saveUserDebugHtml(user.id, res.debugHtml);

          const acc = {
            index: i,
            number: fullNum,
            name: res.name || 'FB User',
            uid: res.uid || '—',
            password,
            cookie: formatCookieHeader(res.cookies || {}),
            pringer: res.printer || '',
            hwFp: res.hwFp || null,
            browserProfile: res.browserProfile || '',
            created: res.status === 'OK',
            reason: res.err || res.status || 'UNKNOWN',
            otps: [],
            otpCount: 0,
            pendingItem: null,
          };

          if (res.status === 'OK') {
            runState.okCount += 1;
            storeUserAccount(user.id, {
              name: acc.name,
              phone: fullNum,
              pass: password,
              uid: acc.uid,
              status: 'OK',
              confirmed: true,
              printer: acc.pringer,
              engine: 'kup-fbtools',
              cookies: res.cookies || {},
            });
            const uMap = readUsersMap();
            if (uMap[user.id]) {
              uMap[user.id].totalOk += 1;
              writeUsersMap(uMap);
            }
            await sendMessage(
              chatId,
              [
                `✅ <b>ACCOUNT #${i} — CREATED SUCCESSFULLY</b>`,
                DIVIDER,
                `👤 <b>NAME:</b> ${escapeHtml(acc.name)}`,
                `🆔 <b>UID:</b> <code>${escapeHtml(acc.uid)}</code>`,
                `📱 <b>NUMBER:</b> <code>+${escapeHtml(fullNum)}</code>`,
                `🔒 <b>PASSWORD:</b> <code>${escapeHtml(password)}</code>`,
                acc.browserProfile ? `🌐 <b>BROWSER:</b> <code>${escapeHtml(acc.browserProfile)}</code>` : '',
                acc.hwFp ? `🧬 <b>HARDWARE FP:</b> <code>MAC ${escapeHtml(acc.hwFp.macAddress)}</code> • <code>${escapeHtml(acc.hwFp.webglVendor)}</code> • <code>${escapeHtml(acc.hwFp.screenResolution)}</code>` : '',
                `<blockquote><b>FULL COOKIE:</b>\n<code>${escapeHtml(acc.cookie.slice(0, 400))}${acc.cookie.length > 400 ? '...' : ''}</code></blockquote>`,
              ].filter(Boolean).join('\n'),
              { inline_keyboard: [[btnOk('📦 তৈরি হওয়া অ্যাকাউন্টস', 'menu:accounts')]] }
            );
          } else if ((res.status === 'CONFIRM' || res.status === 'CHECKPOINT') && res.pendingPayload) {
            runState.pendingCount += 1;
            const pItem = {
              ...res.pendingPayload,
              autoVerify: true,
              fbToolsSource: '2oo9',
              poolClaimedAt: Date.now(),
            };
            acc.pendingItem = pItem;
            upsertUserPending(user.id, pItem);
          } else {
            runState.failCount += 1;
          }

          accounts.push(acc);
          if (i < totalTarget && !runState.abortRequested) {
            const betweenMs = cfg.fb_tools_human_delay !== false ? humanDelayMs(1800, 3600, 0.15) : 1200;
            await sleepAbort(betweenMs, () => runState.abortRequested);
          }
        }

        runState.running = false;
        runState.currentNumber = null;

        const watchTargets = accounts.filter((a) => a.created || a.pendingItem);
        const summaryLines = [
          `📋 <b>BATCH SUMMARY &amp; ALL CREATED ACCOUNTS</b>`,
          DIVIDER,
          `✔ <b>তৈরি সফল (Ready):</b> <code>${accounts.filter((a) => a.created).length}</code>`,
          `🔐 <b>OTP অপেক্ষমাণ:</b> <code>${accounts.filter((a) => a.pendingItem).length}</code>`,
          `✘ <b>ব্যর্থ (Failed):</b> <code>${accounts.filter((a) => !a.created && !a.pendingItem).length}</code>`,
          ``,
          ...accounts.map((a) => {
            if (a.created) return `#${a.index} ✔ <b>${escapeHtml(a.name)}</b> | <code>${escapeHtml(a.uid)}</code> | <code>+${escapeHtml(a.number)}</code>`;
            if (a.pendingItem) return `#${a.index} 🔐 <code>+${escapeHtml(a.number)}</code> (KUP SMS OTP পেলে অটো ভেরিফাই হবে)`;
            return `#${a.index} ✘ <code>+${escapeHtml(a.number)}</code> (${escapeHtml(String(a.reason).slice(0, 60))})`;
          }),
        ];
        if (progMsgId) {
          await editMessage(chatId, progMsgId, summaryLines.join('\n'), {
            inline_keyboard: [[btnOk('📦 অ্যাকাউন্টস দেখুন', 'menu:accounts'), btnNav('🛠 FB Tools', 'menu:fb_tools')]],
          });
        }

        if (watchTargets.length > 0 && !runState.abortRequested) {
          await runFbToolsMultiOtpWatcher(chatId, user, watchTargets, cfg);
        }

        const lastCfg = fbToolsLastBatchConfig.get(user.id);
        const postKb = [];
        if (lastCfg) {
          postKb.push([btnOk('🔄 একই রেঞ্জে আরেকটি ব্যাচ চালান', 'fbtools:rerun')]);
          postKb.push([btnNav('🌐 রেঞ্জ / দেশ পরিবর্তন করুন', 'fbtools:change_source')]);
        }
        postKb.push([
          btnOk('📦 তৈরি হওয়া অ্যাকাউন্ট দেখুন', 'menu:accounts'),
          btnNav('🔙 FB Tools মেনুতে ফিরুন', 'menu:fb_tools'),
        ]);
        postKb.push([btnNav('❌ মেইন মেনুতে যান', 'menu:home')]);
        await sendMessage(
          chatId,
          [
            `✅ <b>BATCH COMPLETE — এখন কী করতে চান?</b>`,
            DIVIDER,
            lastCfg ? `📡 <b>KUP SMS রেঞ্জ:</b> <code>${escapeHtml(lastCfg.rangeLabel || lastCfg.rangeId)}</code>` : '',
            `নিচের অপশন থেকে পরবর্তী কাজ বেছে নিন:`,
          ].filter(Boolean).join('\n'),
          { inline_keyboard: postKb }
        );
      } catch (err) {
        runState.running = false;
        pushBotLog(`KUP FB Tools batch error: ${err instanceof Error ? err.message : String(err)}`);
        await sendMessage(chatId, `❌ <b>FB Tools এ সমস্যা হয়েছে:</b> <code>${escapeHtml(err instanceof Error ? err.message : 'Unknown error')}</code>`, {
          inline_keyboard: [[btnNav('⬅️ FB Tools মেনু', 'menu:fb_tools')]],
        });
      }
    })();
  }

  async function renderAdminHome(chatId, editMsgId, probeStatus = null) {
    const st = readSettings();
    const brand = st.brandName || DEFAULT_BRAND_NAME;
    const adminKeys = Array.isArray(st.kupApiKeys) ? st.kupApiKeys.map((k) => String(k || '').trim()).filter(Boolean) : [];
    const activeKeys = resolveHbx2oo9Keys(st);
    const keySourceBadge = adminKeys.length > 0
      ? `🟢 <b>অ্যাডমিন কাস্টম API</b> (<code>${adminKeys.length}</code>টি Key)`
      : `🟡 <b>সিস্টেম ডিফল্ট API</b> (<code>অ্যাডমিন Key এখনো সেট করা হয়নি</code>)`;

    const globalProxies = readGlobalProxies();
    const rotEnabled = st.autoIpRotate !== false;
    const rotBadge = rotEnabled
      ? `🟢 <b>চালু (১-মিনিট অটো রোটেশন • সাইকেল ${autoIpRotator.cycleStep}/${autoIpRotator.cycleMax})</b>`
      : `🔴 <b>বন্ধ</b>`;
    const activeExitIp = autoIpRotator.currentExitIp || 'চেক হচ্ছে...';
    const routeMode = globalProxies.length > 0
      ? `🌐 <b>প্রক্সি পুল:</b> <code>${globalProxies.length}টি</code> সক্রিয় প্রক্সি (অফসেট #${autoIpRotator.proxyPoolOffset + 1})`
      : `☁️ <b>ক্লাউড ডিরেক্ট রুট:</b> <code>${autoIpRotator.ipv6Available ? `Dual-Stack IPv4/IPv6 (বর্তমান IPv${autoIpRotator.ipFamily})` : 'Static Cloud IPv4 (প্রক্সি সেট করা নেই)'}</code>`;
    const lastRotText = autoIpRotator.lastRotatedAt
      ? `${Math.max(0, Math.round((Date.now() - autoIpRotator.lastRotatedAt) / 1000))} সে. আগে (${autoIpRotator.lastReason})`
      : 'স্টার্টআপ';

    const lines = [
      `👑 <b>${escapeHtml(brand)} • ADMIN PANEL</b>`,
      DIVIDER,
      `📡 <b>প্যানেল ইঞ্জিন:</b> <code>KUP SMS (api.2oo9.cloud)</code>`,
      `🔑 <b>সক্রিয় API সোর্স:</b> ${keySourceBadge}`,
      `👥 <b>ইউজার মোড:</b> <code>সব ইউজার শুধু অ্যাডমিনের KUP API থেকেই নাম্বার ও OTP পাবে</code>`,
      ``,
      `🔄 <b>১-মিনিট IP রোটেশন (২৫-মি. সাইকেল):</b> ${rotBadge}`,
      routeMode,
      `🛰 <b>বর্তমান আউটবাউন্ড IP:</b> <code>${escapeHtml(activeExitIp)}</code>  •  ⏱ <code>${escapeHtml(lastRotText)}</code>`,
      `🔗 <b>Proxy API URL:</b> ${st.proxyApiUrl ? `🟢 <code>সেট করা আছে</code> (${autoIpRotator.apiSyncErr ? `Err: ${escapeHtml(autoIpRotator.apiSyncErr)}` : `${autoIpRotator.apiSyncCount}টি সিঙ্ক`})` : '⚪ <code>সেট করা নেই</code>'}`,
      globalProxies.length === 0 ? `<blockquote>💡 <b>টিপস:</b> Facebook IP Limit পুরোপুরি এড়াতে নিচের <b>🌐 প্রক্সি এড করুন</b> অথবা <b>🔗 Proxy API URL</b> থেকে Rotating Residential / Mobile Proxy দিন—তাহলে প্রতি ১ মিনিটে এবং LIMIT ধরামাত্রই নতুন ফ্রেশ IP পরিবর্তন হবে।</blockquote>` : '',
      ``,
      `<b>🔐 সেট করা KUP API Keys (${activeKeys.length}টি):</b>`,
      ...activeKeys.map((k, idx) => `• <code>#${idx + 1}</code> <code>${escapeHtml(maskSecretKey(k))}</code>`),
    ].filter(Boolean);

    if (probeStatus) {
      lines.push(
        ``,
        `<b>📡 লাইভ API টেস্ট রেজাল্ট:</b>`,
        `• <b>কানেকশন:</b> ${probeStatus.api2oo9Ok ? `🟢 <b>CONNECTED</b> (${probeStatus.api2oo9RangesCount}টি রেঞ্জ)` : `🔴 <b>${escapeHtml(probeStatus.api2oo9Err || 'Failed')}</b>`}`,
        `• <b>১৫ মি. FB ট্রাফিক:</b> <code>${probeStatus.consoleFbHits}</code>টি FB OTP (মোট <code>${probeStatus.consoleTotalHits}</code> হিট)`,
        `• <b>OTP এন্ডপয়েন্ট:</b> ${probeStatus.otpsOk ? `🟢 <b>READY</b> (${probeStatus.otpsCount}টি OTP)` : `🔴 <b>Error</b>`}`
      );
    }

    const rows = [
      [btnOk('🔑 KUP API Key এড / পরিবর্তন করুন', 'admin:set_kup_keys')],
      [
        btnOk('🌐 প্রক্সি এড করুন', 'admin:set_proxies'),
        btnNav('🔗 Proxy API URL', 'admin:set_proxy_api'),
      ],
      [
        btnOk('🔄 এখনই IP পরিবর্তন করুন', 'admin:rotate_ip_now'),
        btnNav(rotEnabled ? '⏸ ১-মি. রোটেশন: ON' : '▶ ১-মি. রোটেশন: OFF', 'admin:toggle_ip_rotate'),
      ],
      [btnNav('📡 KUP API টেস্ট করুন', 'admin:kup_test'), btnOk('🔄 Refresh', 'admin:home')],
    ];
    if (globalProxies.length > 0 || st.proxyApiUrl) {
      rows.push([btnBad('🗑 প্রক্সি / Proxy API মুছুন', 'admin:clear_proxies')]);
    }
    if (adminKeys.length > 0) {
      rows.push([btnBad('🗑 অ্যাডমিন API Key মুছে ডিফল্ট দিন', 'admin:clear_kup_keys')]);
    }
    rows.push([btnNav('⬅️ Main Menu', 'menu:home')]);

    const kb = { inline_keyboard: rows };
    if (editMsgId) await editMessage(chatId, editMsgId, lines.join('\n'), kb);
    else await sendMessage(chatId, lines.join('\n'), kb);
  }

  // ── FB CHECK (UP TO 1000 NUMBERS VIA FACEBOOK API -> FRESH / ALREADY REGISTERED) ──
  const fbCheckRuns = new Map();

  function parseFbCheckNumbers(rawValues, defaultCc = '880') {
    const seen = new Set();
    const out = [];
    for (const rawItem of rawValues || []) {
      const raw = String(rawItem || '').trim();
      if (!raw) continue;
      const digitsOnly = raw.replace(/\D/g, '');
      if (digitsOnly.length < 7 || digitsOnly.length > 15) continue;
      const det = detectCountryFromNumber(raw, defaultCc);
      const norm = det?.normalized || (digitsOnly.length >= 8 ? digitsOnly : '');
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      out.push(norm);
    }
    return {
      numbers: out.slice(0, 1000),
      totalValid: out.length,
      truncated: Math.max(0, out.length - 1000),
    };
  }

  async function renderFbCheckPrompt(chatId, uid, editMsgId) {
    const curRun = fbCheckRuns.get(uid);
    if (curRun?.running) {
      const msg = [
        `🔍 <b>FB CHECK • কাজ চলছে</b>`,
        DIVIDER,
        `📊 প্রোগ্রেস: <code>${curRun.completed}/${curRun.total}</code>`,
        `🟢 ফ্রেশ: <code>${curRun.freshCount}</code>  •  🔴 অলরেডি রেজিস্ট্রেশন: <code>${curRun.takenCount}</code>`,
      ].join('\n');
      const kb = { inline_keyboard: [[btnBad('🛑 চেক বন্ধ করুন', 'fbcheck:stop'), btnNav('⬅️ মেইন মেনু', 'menu:home')]] };
      if (editMsgId) await editMessage(chatId, editMsgId, msg, kb);
      else await sendMessage(chatId, msg, kb);
      return;
    }

    promptSessions.set(uid, { kind: 'awaiting_fbcheck_numbers' });
    const msg = [
      `🔍 <b>FB CHECK • PC Clone অ্যাকাউন্ট চেকার</b>`,
      DIVIDER,
      `<blockquote>⚡ একসাথে সর্বোচ্চ <b>১,০০০টি নাম্বার</b> Facebook Account Search API দিয়ে নির্ভুলভাবে চেক করে আলাদা ফাইল পাবেন:\n🟢 <b>ফ্রেশ অ্যাকাউন্ট</b> (Facebook খোলা নেই)\n🔴 <b>অলরেডি রেজিস্ট্রেশন</b> (Facebook অ্যাকাউন্ট আছে)\n⚠️ <b>লিমিট/অনিশ্চিত</b> (যদি কোনো নাম্বার চেক না হয়, ভুল করে ফ্রেশ দেখাবে না)</blockquote>`,
      ``,
      `📥 <b>সর্বোচ্চ ১,০০০টি নাম্বার নিচে পেস্ট করে পাঠান</b> (প্রতি লাইনে ১টি), অথবা <code>.txt</code> / <code>.csv</code> / <code>.xlsx</code> ফাইল আপলোড করুন:`,
    ].join('\n');
    const kb = { inline_keyboard: [[btnBad('❌ বাতিল', 'menu:home')]] };
    if (editMsgId) await editMessage(chatId, editMsgId, msg, kb);
    else await sendMessage(chatId, msg, kb);
  }

  async function startFbCheckBatch(chatId, user, numbers, truncated = 0) {
    const uid = user.id;
    const prevRun = fbCheckRuns.get(uid);
    if (prevRun?.running) {
      await sendMessage(chatId, '⚠️ আগে থেকে একটি FB check চলছে। আগে সেটি শেষ বা বন্ধ করুন।', {
        inline_keyboard: [[btnBad('🛑 চেক বন্ধ করুন', 'fbcheck:stop')]],
      });
      return;
    }

    const total = numbers.length;
    const cfg = readUserConfig(uid);
    const runState = {
      running: true,
      abortRequested: false,
      total,
      completed: 0,
      freshCount: 0,
      takenCount: 0,
      unknownCount: 0,
      startedAt: Date.now(),
    };
    fbCheckRuns.set(uid, runState);

    const progRes = await sendMessage(
      chatId,
      [
        `🔍 <b>FB CHECK • ${total}টি নাম্বার চেক হচ্ছে...</b>`,
        DIVIDER,
        truncated > 0 ? `ℹ️ ১,০০০ লিমিটের কারণে প্রথম ১,০০০টি নেওয়া হয়েছে (বাদ: ${truncated}টি)` : '',
        `📊 PROGRESS <code>[${renderProgressBar(0, total)}]</code> <code>0%</code> (<code>0/${total}</code>)`,
        `🟢 ফ্রেশ: <code>0</code>  •  🔴 অলরেডি রেজিস্ট্রেশন: <code>0</code>  •  ⚠️ বাকি: <code>${total}</code>`,
      ].filter(Boolean).join('\n'),
      { inline_keyboard: [[btnBad('🛑 চেক বন্ধ করুন', 'fbcheck:stop')]] }
    );
    const progMsgId = progRes.ok ? progRes.result?.message_id : null;
    pushBotLog(`User ${uid} started FB check (${total} numbers)`);

    (async () => {
      const freshList = [];
      const registeredList = [];
      const unknownList = [];
      let nextIdx = 0;

      try {
        await harvestGqlSessionDirect(true, { timeoutMs: 10000, shouldAbort: () => runState.abortRequested }).catch(() => null);
        const proxyPool = getEffectiveProxyPool(uid);
        const badProxies = new Set();

        const updateProgress = async (force = false) => {
          if (!progMsgId) return;
          const pct = total > 0 ? Math.min(100, Math.floor((runState.completed / total) * 100)) : 100;
          await editMessage(
            chatId,
            progMsgId,
            [
              `🔍 <b>FB CHECK • ফেসবুক API চেকিং চলছে...</b>`,
              DIVIDER,
              `📊 PROGRESS <code>[${renderProgressBar(runState.completed, total)}]</code> <code>${pct}%</code> (<code>${runState.completed}/${total}</code>)`,
              `🟢 <b>ফ্রেশ অ্যাকাউন্ট:</b> <code>${runState.freshCount}</code>  •  🔴 <b>অলরেডি রেজিস্ট্রেশন:</b> <code>${runState.takenCount}</code>`,
              runState.unknownCount > 0 ? `⚠️ <b>চেক ব্যর্থ/লিমিট:</b> <code>${runState.unknownCount}</code>` : '',
            ].filter(Boolean).join('\n'),
            { inline_keyboard: [[btnBad('🛑 চেক বন্ধ করুন', 'fbcheck:stop')]] },
            { throttle: true, noRetry: true, minIntervalMs: force ? 600 : 2000 }
          );
        };

        const checkOne = async (num, idx) => {
          const det = detectCountryFromNumber(`+${num}`, cfg.cc);
          for (let attempt = 1; attempt <= 4 && !runState.abortRequested; attempt++) {
            const px = proxyPool.length > 0 && (attempt > 1 || cfg.gql_via_direct === false)
              ? selectSmartProxy(proxyPool, autoIpRotator.proxyPoolOffset + idx + attempt, badProxies, cfg.proxy_mode || 'rotate', cfg.proxy || null)
              : null;
            const fam = px ? undefined : (autoIpRotator.enabled ? getDirectIpFamilyForAttempt(idx + attempt) : undefined);
            let gql;
            try {
              gql = await checkNumberGraphql(`+${num}`, {
                cc: det?.cc || cfg.cc,
                proxy: px,
                ipFamily: fam,
                forceRefreshSession: attempt >= 3,
                strictProxy: false,
                timeoutMs: 9000,
                shouldAbort: () => runState.abortRequested,
              });
            } catch {
              gql = { status: 'unknown' };
            }
            if (gql.status === 'free' || gql.status === 'taken') return gql.status;
            if (gql.status === 'ratelimit') {
              if (px) badProxies.add(proxyHealthKey(px));
              else if (fam) markDirectIpLimit(fam);
              rotateOutboundIpState('fbcheck-limit', proxyPool);
            }
            if (attempt < 4) await sleepAbort(450 * attempt, () => runState.abortRequested);
          }
          return 'unknown';
        };

        const workerCount = proxyPool.length > 0 ? Math.min(12, total) : Math.min(6, total);
        await Promise.all(
          Array.from({ length: workerCount }, async () => {
            while (!runState.abortRequested) {
              const idx = nextIdx++;
              if (idx >= total) break;
              const num = numbers[idx];
              const status = await checkOne(num, idx);
              if (status === 'free') {
                freshList.push(`+${num}`);
                runState.freshCount += 1;
              } else if (status === 'taken') {
                registeredList.push(`+${num}`);
                runState.takenCount += 1;
              } else {
                unknownList.push(`+${num}`);
                runState.unknownCount += 1;
              }
              runState.completed += 1;
              if (runState.completed % 5 === 0 || runState.completed === total) {
                await updateProgress(runState.completed === total);
              }
              if (proxyPool.length === 0 && !runState.abortRequested) {
                await sleepAbort(80 + Math.floor(Math.random() * 100), () => runState.abortRequested);
              }
            }
          })
        );

        runState.running = false;
        const elapsedSec = Math.max(1, Math.round((Date.now() - runState.startedAt) / 1000));

        const summaryLines = [
          runState.abortRequested ? `🛑 <b>FB CHECK বন্ধ করা হয়েছে</b>` : `✅ <b>FB CHECK সম্পন্ন হয়েছে!</b>`,
          DIVIDER,
          `📊 <b>মোট চেক:</b> <code>${runState.completed}/${total}</code>  •  ⏱ <code>${elapsedSec}s</code>`,
          `🟢 <b>ফ্রেশ অ্যাকাউন্ট (Fresh):</b> <code>${freshList.length}</code>টি`,
          `🔴 <b>অলরেডি রেজিস্ট্রেশন (Registered):</b> <code>${registeredList.length}</code>টি`,
          unknownList.length > 0 ? `⚠️ <b>চেক ব্যর্থ:</b> <code>${unknownList.length}</code>টি` : '',
        ].filter(Boolean);

        if (freshList.length > 0 && freshList.length <= 15) {
          summaryLines.push(``, `🟢 <b>ফ্রেশ নাম্বারসমূহ:</b>`, `<code>${freshList.map((n) => escapeHtml(n)).join('\n')}</code>`);
        }
        if (registeredList.length > 0 && registeredList.length <= 15) {
          summaryLines.push(``, `🔴 <b>অলরেডি রেজিস্ট্রেশন নাম্বারসমূহ:</b>`, `<code>${registeredList.map((n) => escapeHtml(n)).join('\n')}</code>`);
        }

        const doneKb = {
          inline_keyboard: [
            [btnOk('🔍 আবার চেক করুন', 'menu:fb_check'), btnNav('⬅️ মেইন মেনু', 'menu:home')],
          ],
        };
        if (progMsgId) await editMessage(chatId, progMsgId, summaryLines.join('\n'), doneKb);
        else await sendMessage(chatId, summaryLines.join('\n'), doneKb);

        if (freshList.length > 0) {
          await sendDocumentText(
            chatId,
            `FB_FRESH_${freshList.length}.txt`,
            freshList.join('\n'),
            `🟢 ফ্রেশ অ্যাকাউন্ট (${freshList.length}টি) — Facebook খোলা নেই`
          );
        }
        if (registeredList.length > 0) {
          await sendDocumentText(
            chatId,
            `FB_ALREADY_REGISTERED_${registeredList.length}.txt`,
            registeredList.join('\n'),
            `🔴 অলরেডি রেজিস্ট্রেশন (${registeredList.length}টি) — আগে থেকেই Facebook অ্যাকাউন্ট আছে`
          );
        }
        if (unknownList.length > 0) {
          await sendDocumentText(
            chatId,
            `FB_UNCHECKED_${unknownList.length}.txt`,
            unknownList.join('\n'),
            `⚠️ চেক ব্যর্থ / রেট-লিমিট (${unknownList.length}টি) — পুনরায় চেক করুন`
          );
        }
        pushBotLog(`User ${uid} finished FB check: fresh=${freshList.length}, taken=${registeredList.length}, unknown=${unknownList.length}`);
      } catch (err) {
        runState.running = false;
        await sendMessage(chatId, `❌ <b>FB check এ সমস্যা হয়েছে:</b> <code>${escapeHtml(err instanceof Error ? err.message : 'Error')}</code>`, {
          inline_keyboard: [[btnNav('⬅️ মেইন মেনু', 'menu:home')]],
        });
      }
    })();
  }

  async function processMessage(msg) {
    if (!msg.from) return;
    const chatId = msg.chat.id;
    const st = readSettings();
    const user = getOrCreateUser(msg.from);
    const uid = user.id;
    const isAdmin = isUserAdmin(user, st);
    const text = (msg.text || msg.caption || '').trim();

    if (text.startsWith('/start') || text.startsWith('/menu')) {
      promptSessions.delete(uid);
      await renderHome(chatId, msg.from);
      return;
    }
    if (text.startsWith('/cancel')) {
      promptSessions.delete(uid);
      await sendMessage(chatId, '✅ <b>Prompt Cancelled</b>\nReturned to idle state.', {
        inline_keyboard: [[btnNav('⬅️ Main Menu', 'menu:home')]],
      });
      return;
    }
    if (text.startsWith('/support')) {
      promptSessions.delete(uid);
      await renderSupportMenu(chatId, uid);
      return;
    }

    if (st.maintenanceMode && !isAdmin) {
      await renderHome(chatId, msg.from);
      return;
    }
    if (user.status === 'blocked' || (user.status !== 'approved' && !isAdmin)) {
      await renderHome(chatId, msg.from);
      return;
    }
    if (!isAdmin && st.requireChannelJoin) {
      const ch = await checkChannelMembership(uid, st);
      if (!ch.ok) {
        await renderHome(chatId, msg.from);
        return;
      }
    }

    if (text.startsWith('/fbtools')) {
      promptSessions.delete(uid);
      await renderFbToolsMenu(chatId, uid);
      return;
    }
    if (text.startsWith('/fbcheck')) {
      promptSessions.delete(uid);
      await renderFbCheckPrompt(chatId, uid);
      return;
    }
    if (text.startsWith('/support')) {
      promptSessions.delete(uid);
      await renderSupportMenu(chatId, uid);
      return;
    }
    if (text.startsWith('/accounts')) {
      promptSessions.delete(uid);
      await renderAccountsMenu(chatId, uid, 'ready');
      return;
    }
    if (text.startsWith('/admin')) {
      if (!isAdmin) {
        await sendMessage(chatId, '⛔ Admin access only.', {
          inline_keyboard: [[btnNav('⬅️ Main Menu', 'menu:home')]],
        });
        return;
      }
      promptSessions.delete(uid);
      await renderAdminHome(chatId);
      return;
    }

    const session = promptSessions.get(uid);

    if (msg.document) {
      if (session?.kind === 'awaiting_fbcheck_numbers') {
        const doc = msg.document;
        if (doc.file_size && doc.file_size > MAX_NUMBER_UPLOAD_BYTES) {
          await sendMessage(chatId, '❌ ফাইলটি অনেক বড় (সর্বোচ্চ ১০ MB)।', {
            inline_keyboard: [[btnBad('❌ বাতিল', 'menu:home')]],
          });
          return;
        }
        const fileRes = await tgCall('getFile', { file_id: doc.file_id });
        if (!fileRes.ok || !fileRes.result?.file_path) {
          await sendMessage(chatId, '❌ ফাইল ডাউনলোড করা যায়নি, আবার পাঠান।');
          return;
        }
        const buf = await tgDownloadFileBuffer(fileRes.result.file_path);
        const fName = String(doc.file_name || '').toLowerCase();
        const rawTokens = fName.endsWith('.xlsx')
          ? parseXlsxBuffer(buf)
          : fName.endsWith('.csv')
          ? parseCsvBuffer(buf)
          : parseTxtBuffer(buf);
        const cfg = readUserConfig(uid);
        const parsed = parseFbCheckNumbers(rawTokens, cfg.cc);
        if (parsed.numbers.length === 0) {
          await sendMessage(chatId, '⚠️ ফাইলে কোনো সঠিক ফোন নাম্বার পাওয়া যায়নি। আবার পাঠান:', {
            inline_keyboard: [[btnBad('❌ বাতিল', 'menu:home')]],
          });
          return;
        }
        promptSessions.delete(uid);
        await startFbCheckBatch(chatId, user, parsed.numbers, parsed.truncated);
        return;
      }
      await renderHome(chatId, msg.from);
      return;
    }

    if (!session) {
      await renderHome(chatId, msg.from);
      return;
    }

    if (session.kind === 'awaiting_fbcheck_numbers') {
      const cfg = readUserConfig(uid);
      const rawLines = text.split(/[\r\n,;|]+/).map((s) => s.trim()).filter(Boolean);
      const rawTokens = [];
      for (const chunk of rawLines) {
        if (chunk.replace(/\D/g, '').length > 15) {
          rawTokens.push(...chunk.split(/\s+/).map((s) => s.trim()).filter(Boolean));
        } else {
          rawTokens.push(chunk);
        }
      }
      const parsed = parseFbCheckNumbers(rawTokens, cfg.cc);
      if (parsed.numbers.length === 0) {
        await sendMessage(chatId, '⚠️ কোনো সঠিক ফোন নাম্বার পাওয়া যায়নি। প্রতি লাইনে ১টি নাম্বার (সর্বোচ্চ ১,০০০টি) পাঠান:', {
          inline_keyboard: [[btnBad('❌ বাতিল', 'menu:home')]],
        });
        return;
      }
      promptSessions.delete(uid);
      await startFbCheckBatch(chatId, user, parsed.numbers, parsed.truncated);
      return;
    }

    if (session.kind === 'awaiting_fbtools_pw') {
      const pw = text.trim();
      if (pw.length < 6) {
        await sendMessage(chatId, '❌ পাসওয়ার্ড কমপক্ষে <code>6</code> অক্ষরের হতে হবে। আবার দিন:', {
          inline_keyboard: [[btnBad('❌ বাতিল', 'menu:fb_tools')]],
        });
        return;
      }
      promptSessions.delete(uid);
      writeUserConfig(uid, { fb_tools_password: pw });
      await sendMessage(chatId, `✅ পাসওয়ার্ড সেভ হয়েছে (<code>${pw.length} অক্ষর</code>)।`);
      await renderFbToolsMenu(chatId, uid);
      return;
    }

    if (session.kind === 'awaiting_admin_kup_keys') {
      if (!isAdmin) {
        promptSessions.delete(uid);
        await sendMessage(chatId, '⛔ Admin access only.');
        return;
      }
      promptSessions.delete(uid);
      const clean = text.trim() === '-'
        ? []
        : Array.from(new Set(text.split(/[\r\n,\s]+/).map((s) => s.trim()).filter(Boolean)));
      writeSettings({ kupApiKeys: clean });
      fbTools2oo9RangeCache.clear();
      pushBotLog(`Admin ${uid} updated KUP SMS API keys (${clean.length} key(s))`);
      await sendMessage(
        chatId,
        clean.length > 0
          ? `✅ <code>${clean.length}টি</code> KUP SMS API Key (<code>mauthapi</code>) অ্যাডমিন প্যানেলে সেভ হয়েছে!\nএখন থেকে সব ইউজার এই API থেকেই নাম্বার ও OTP পাবে।`
          : `♻️ অ্যাডমিন কাস্টম API Key মুছে ডিফল্ট API চালু করা হয়েছে।`
      );
      await renderAdminHome(chatId);
      return;
    }

    if (session.kind === 'awaiting_admin_proxies') {
      if (!isAdmin) {
        promptSessions.delete(uid);
        await sendMessage(chatId, '⛔ Admin access only.');
        return;
      }
      if (text.trim() === '-') {
        promptSessions.delete(uid);
        writeGlobalProxies([]);
        autoIpRotator.proxyPoolOffset = 0;
        autoIpRotator.activeProxy = null;
        await fetchActiveExitIp(null, autoIpRotator.ipFamily);
        pushBotLog(`Admin ${uid} cleared global proxies`);
        await sendMessage(chatId, '♻️ সব গ্লোবাল প্রক্সি মুছে ফেলা হয়েছে।');
        await renderAdminHome(chatId);
        return;
      }
      const parsed = parseProxyLines(text.split(/[\r\n,]+/).map((s) => s.trim()).filter(Boolean).join('\n'));
      if (parsed.length === 0) {
        await sendMessage(
          chatId,
          '❌ কোনো সঠিক প্রক্সি পাওয়া যায়নি। আবার দিন (উদাহরণ: <code>http://user:pass@ip:port</code> বা <code>socks5://ip:port</code> বা <code>ip:port:user:pass</code>):',
          { inline_keyboard: [[btnBad('❌ বাতিল', 'admin:home')]] }
        );
        return;
      }
      promptSessions.delete(uid);
      writeGlobalProxies(parsed);
      autoIpRotator.proxyPoolOffset = 0;
      rotateOutboundIpState('admin-proxies', parsed);
      await fetchActiveExitIp(autoIpRotator.activeProxy, autoIpRotator.ipFamily);
      pushBotLog(`Admin ${uid} saved ${parsed.length} global proxy(ies) (exitIp=${autoIpRotator.currentExitIp || 'checking'})`);
      await sendMessage(
        chatId,
        `✅ <code>${parsed.length}টি</code> প্রক্সি গ্লোবাল পুলে সেভ হয়েছে!\n🛰 বর্তমান আউটবাউন্ড IP: <code>${escapeHtml(autoIpRotator.currentExitIp || 'Checking...')}</code>\nএখন থেকে প্রতি ১ মিনিটে ও LIMIT ধরামাত্রই প্রক্সি পরিবর্তন হবে।`
      );
      await renderAdminHome(chatId);
      return;
    }

    if (session.kind === 'awaiting_admin_proxy_api') {
      if (!isAdmin) {
        promptSessions.delete(uid);
        await sendMessage(chatId, '⛔ Admin access only.');
        return;
      }
      const rawUrl = text.trim();
      if (rawUrl === '-') {
        promptSessions.delete(uid);
        writeSettings({ proxyApiUrl: '' });
        pushBotLog(`Admin ${uid} cleared Proxy API URL`);
        await sendMessage(chatId, '♻️ Proxy API URL মুছে ফেলা হয়েছে।');
        await renderAdminHome(chatId);
        return;
      }
      if (!/^https?:\/\/\S+$/i.test(rawUrl)) {
        await sendMessage(
          chatId,
          '❌ সঠিক HTTP/HTTPS Proxy API লিংক দিন (অথবা মুছতে <code>-</code> পাঠান):',
          { inline_keyboard: [[btnBad('❌ বাতিল', 'admin:home')]] }
        );
        return;
      }
      promptSessions.delete(uid);
      writeSettings({ proxyApiUrl: rawUrl });
      const syncRes = await syncProxiesFromApiUrl(rawUrl);
      if (syncRes.ok) {
        rotateOutboundIpState('admin-proxy-api', syncRes.proxies);
        await fetchActiveExitIp(autoIpRotator.activeProxy, autoIpRotator.ipFamily);
      }
      pushBotLog(`Admin ${uid} set Proxy API URL -> sync=${syncRes.ok ? syncRes.count : syncRes.err}`);
      await sendMessage(
        chatId,
        syncRes.ok
          ? `✅ Proxy API URL সেভ হয়েছে এবং <code>${syncRes.count}টি</code> প্রক্সি সিঙ্ক হয়েছে!\n🛰 বর্তমান IP: <code>${escapeHtml(autoIpRotator.currentExitIp || 'Checking...')}</code>`
          : `⚠️ Proxy API URL সেভ হয়েছে, কিন্তু প্রক্সি সিঙ্ক ব্যর্থ হয়েছে: <code>${escapeHtml(syncRes.err || 'Error')}</code>`
      );
      await renderAdminHome(chatId);
      return;
    }

    if (session.kind === 'awaiting_fbtools_count') {
      const cleanDigits = text.replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d)).replace(/\D/g, '');
      const n = Number(cleanDigits);
      if (!Number.isInteger(n) || n < 1 || n > 15) {
        await sendMessage(chatId, '❌ <code>1</code> থেকে <code>15</code> এর মধ্যে একটি সংখ্যা লিখুন:', {
          inline_keyboard: [[btnBad('❌ বাতিল', 'menu:fb_tools')]],
        });
        return;
      }
      promptSessions.delete(uid);
      await startFbToolsBatch(chatId, user, { count: n });
      return;
    }
  }

  async function processCallback(cb) {
    tgCall('answerCallbackQuery', { callback_query_id: cb.id }, undefined, { noRetry: true }).catch(() => {});
    if (!cb.message) return;
    const chatId = cb.message.chat.id;
    const msgId = cb.message.message_id;
    const st = readSettings();
    const user = getOrCreateUser(cb.from);
    const uid = user.id;
    const isAdmin = isUserAdmin(user, st);
    const data = cb.data || '';

    if (data === 'menu:home' || data === 'prompt:cancel') {
      promptSessions.delete(uid);
      await renderHome(chatId, cb.from, msgId);
      return;
    }
    if (data === 'menu:support') {
      promptSessions.delete(uid);
      await renderSupportMenu(chatId, uid, msgId);
      return;
    }

    if (st.maintenanceMode && !isAdmin) {
      await renderHome(chatId, cb.from, msgId);
      return;
    }
    if (user.status === 'blocked' || (user.status !== 'approved' && !isAdmin)) {
      await renderHome(chatId, cb.from, msgId);
      return;
    }
    if (!isAdmin && st.requireChannelJoin) {
      const ch = await checkChannelMembership(uid, st);
      if (!ch.ok) {
        await renderHome(chatId, cb.from, msgId);
        return;
      }
    }

    if (data === 'menu:accounts') {
      promptSessions.delete(uid);
      await renderAccountsMenu(chatId, uid, 'ready', msgId);
      return;
    }
    if (data.startsWith('accounts:view:')) {
      const view = data.slice('accounts:view:'.length);
      const filter = view === 'failed' ? 'failed' : view === 'all' ? 'all' : 'ready';
      await renderAccountsMenu(chatId, uid, filter, msgId);
      return;
    }
    if (data === 'accounts:clearconfirm') {
      await editMessage(
        chatId,
        msgId,
        [
          `⚠️ <b>CONFIRM CLEAR HISTORY</b>`,
          DIVIDER,
          `Are you sure you want to clear all account history for your Telegram ID?`,
          `<blockquote>This permanently removes your Ready, Failed, and CSV/TXT records.</blockquote>`,
        ].join('\n'),
        {
          inline_keyboard: [
            [
              btnBad('🗑 Yes, Clear All', 'accounts:clearnow'),
              btnNav('⬅️ Back (Keep)', 'menu:accounts'),
            ],
          ],
        }
      );
      return;
    }
    if (data === 'accounts:clearnow') {
      clearUserAccounts(uid);
      await renderAccountsMenu(chatId, uid, 'ready', msgId);
      return;
    }
    if (data === 'accounts:lastcookie') {
      const allAccs = readUserAccounts(uid);
      const latest = allAccs.find((a) => a.status === 'OK') || allAccs[0];
      if (!latest) {
        await sendMessage(chatId, 'No accounts logged yet.', {
          inline_keyboard: [[btnNav('⬅️ Accounts Vault', 'menu:accounts')]],
        });
        return;
      }
      const cstr = Object.entries(latest.cookies || {}).map(([k, v]) => `${k}=${v}`).join('; ') || '-';
      const cappedCookie = cstr.length > 1800 ? cstr.slice(0, 1800) + '...' : cstr;
      await sendMessage(
        chatId,
        [
          `🔍 <b>LATEST ACCOUNT DETAILS</b>`,
          DIVIDER,
          `🔑 <b>UID|Pass:</b> <code>${escapeHtml(latest.uid || '-')}| ${escapeHtml(latest.password)}</code>`.replace('| ', '|'),
          `📱 <b>Number:</b> <code>+${escapeHtml(latest.number)}</code>`,
          `📌 <b>Status:</b> <b>${escapeHtml(latest.status)}</b>`,
          ``,
          `<blockquote>🍪 <code>${escapeHtml(cappedCookie)}</code></blockquote>`,
        ].join('\n'),
        {
          inline_keyboard: [
            [
              btnNav('📦 Accounts Vault', 'menu:accounts'),
              btnNav('⬅️ Main Menu', 'menu:home'),
            ],
          ],
        }
      );
      return;
    }
    if (data === 'accounts:txt') {
      const seenUids = new Set();
      const okLines = readUserAccounts(uid)
        .filter((a) => a.status === 'OK' && a.uid && !seenUids.has(a.uid) && (seenUids.add(a.uid), true))
        .map((a) => `${a.uid}|${a.password}`);
      await sendDocumentText(chatId, `NEW_ACCOUNT_SUCCESS_${uid}.txt`, okLines.join('\n') || 'No ready accounts yet.', 'Ready UID|Password');
      return;
    }
    if (data === 'accounts:uidpasscookies') {
      const seenUids = new Set();
      const okLines = readUserAccounts(uid)
        .filter((a) => a.status === 'OK' && a.uid && !seenUids.has(a.uid) && (seenUids.add(a.uid), true))
        .map((a) => `${a.uid}|${a.password}|${formatCookieHeader(a.cookies || {})}`);
      await sendDocumentText(
        chatId,
        `UID_PASS_COOKIES_${uid}.txt`,
        okLines.join('\n') || 'No ready accounts yet.',
        `UID|Pass|Cookies (${okLines.length})`
      );
      return;
    }
    if (data === 'accounts:csv') {
      const header = ['timestamp', 'name', 'number', 'password', 'uid', 'status', 'confirmed', 'cookie'].join(',');
      const rows = readUserAccounts(uid).map((a) => {
        const cstr = Object.entries(a.cookies || {}).map(([k, v]) => `${k}=${v}`).join('; ');
        return [a.ts, a.name, a.number, a.password, a.uid, a.status, a.confirmed, cstr].map(csvCell).join(',');
      });
      await sendDocumentText(chatId, `siyam_export_${uid}.csv`, [header, ...rows].join('\n'), 'Full Accounts CSV');
      return;
    }
    if (data === 'accounts:loginsheet') {
      const header = ['number', 'uid', 'password', 'name', 'status'].join(',');
      const rows = readUserAccounts(uid)
        .filter((a) => a.uid)
        .map((a) => [a.number, a.uid, a.password, a.name, a.status].map(csvCell).join(','));
      await sendDocumentText(chatId, `siyam_login_sheet_${uid}.csv`, [header, ...rows].join('\n'), 'Login Sheet CSV');
      return;
    }
    if (data === 'accounts:fulltxt') {
      const files = getUserFiles(uid);
      const body = fs.existsSync(files.accountsTxt) ? fs.readFileSync(files.accountsTxt, 'utf-8') : 'No accounts logged yet.';
      await sendDocumentText(chatId, `siyam_accounts_${uid}.txt`, body, 'Full Account Blocks');
      return;
    }

    if (data === 'menu:fb_tools') {
      promptSessions.delete(uid);
      await renderFbToolsMenu(chatId, uid, msgId);
      return;
    }
    if (data === 'menu:fb_check') {
      promptSessions.delete(uid);
      await renderFbCheckPrompt(chatId, uid, msgId);
      return;
    }
    if (data === 'menu:support') {
      promptSessions.delete(uid);
      await renderSupportMenu(chatId, uid, msgId);
      return;
    }
    if (data === 'fbcheck:stop') {
      const chkRun = fbCheckRuns.get(uid);
      if (chkRun?.running) {
        chkRun.abortRequested = true;
        await sendMessage(chatId, '🛑 FB check বন্ধ করা হচ্ছে...');
      } else {
        await sendMessage(chatId, 'ℹ️ এখন কোনো FB check চলছে না।');
      }
      return;
    }
    if (data === 'fbtools:start_flow') {
      promptSessions.delete(uid);
      await renderFbToolsCountPicker(chatId, uid, msgId);
      return;
    }
    if (data === 'fbtools:pick_target') {
      await renderFbTools2oo9Ranges(chatId, uid, 0, true, msgId);
      return;
    }
    if (data === 'fbtools:server_status') {
      promptSessions.delete(uid);
      await renderFbToolsServerStatus(chatId, uid, msgId);
      return;
    }
    if (data === 'fbtools:toggle_delay') {
      const cfgNow = readUserConfig(uid);
      writeUserConfig(uid, { fb_tools_human_delay: cfgNow.fb_tools_human_delay === false });
      await renderFbToolsMenu(chatId, uid, msgId);
      return;
    }
    if (data === 'fbtools:setpw') {
      promptSessions.set(uid, { kind: 'awaiting_fbtools_pw' });
      await sendMessage(
        chatId,
        `🔑 <b>নতুন পাসওয়ার্ড সেট করুন (FB Tools)</b>\nঅ্যাকাউন্ট তৈরির জন্য কমপক্ষে <code>6</code> অক্ষরের পাসওয়ার্ড লিখুন:`,
        { inline_keyboard: [[btnBad('❌ বাতিল', 'menu:fb_tools')]] }
      );
      return;
    }
    if (data === 'fbtools:viewpw') {
      const savedPw = resolveFbToolsPassword(readUserConfig(uid));
      await sendMessage(
        chatId,
        savedPw ? `🔐 <b>বর্তমান পাসওয়ার্ড:</b> <code>${escapeHtml(savedPw)}</code>` : '⚠️ এখনো কোনো পাসওয়ার্ড সেট করা হয়নি।',
        { inline_keyboard: [[btnNav('⬅️ FB Tools মেনু', 'menu:fb_tools')]] }
      );
      return;
    }
    if (data.startsWith('fbtools:2oo9_ranges:')) {
      const page = Number(data.slice('fbtools:2oo9_ranges:'.length)) || 0;
      await renderFbTools2oo9Ranges(chatId, uid, page, false, msgId);
      return;
    }
    if (data.startsWith('fbtools:2oo9_ranges_ref:')) {
      const page = Number(data.slice('fbtools:2oo9_ranges_ref:'.length)) || 0;
      await renderFbTools2oo9Ranges(chatId, uid, page, true, msgId);
      return;
    }
    if (data.startsWith('fbtools:pick2oo9:')) {
      const parts = data.slice('fbtools:pick2oo9:'.length).split(':');
      const page = Number(parts[0]) || 0;
      const idx = Number(parts[1]);
      const cached = fbTools2oo9RangeCache.get(uid);
      const picked = Number.isInteger(idx) && cached?.ranges?.[idx] ? cached.ranges[idx] : null;
      if (!picked) {
        await renderFbTools2oo9Ranges(chatId, uid, page, true, msgId);
        return;
      }
      writeUserConfig(uid, {
        fb_tools_source: '2oo9',
        fb_tools_2oo9_range: picked.range,
        fb_tools_2oo9_range_label: picked.label || picked.countryName || picked.range,
        fb_tools_2oo9_sid: picked.sid || 'Facebook',
      });
      await renderFbToolsCountPicker(chatId, uid, msgId);
      return;
    }
    if (data === 'fbtools:custom_count') {
      promptSessions.set(uid, { kind: 'awaiting_fbtools_count' });
      await sendMessage(
        chatId,
        `🔢 <b>কাস্টম অ্যাকাউন্ট সংখ্যা (১–১৫)</b>\nএকসাথে কতটি অ্যাকাউন্ট বানাতে চান তা সংখ্যায় লিখুন (<code>১ থেকে ১৫</code>):`,
        { inline_keyboard: [[btnBad('❌ বাতিল', 'menu:fb_tools')]] }
      );
      return;
    }
    if (data.startsWith('fbtools:start:')) {
      const cnt = Math.max(1, Math.min(15, Number(data.slice('fbtools:start:'.length)) || 1));
      await startFbToolsBatch(chatId, user, { count: cnt });
      return;
    }
    if (data === 'fbtools:stop_watch') {
      fbToolsWatchAbort.set(String(uid), true);
      await sendMessage(chatId, '🛑 OTP ওয়াচার বন্ধ করা হচ্ছে...');
      return;
    }
    if (data === 'fbtools:rerun') {
      const lastCfg = fbToolsLastBatchConfig.get(uid);
      if (!lastCfg) {
        await renderFbToolsMenu(chatId, uid, msgId);
        return;
      }
      await startFbToolsBatch(chatId, user, {
        count: lastCfg.count,
        rangeId: lastCfg.rangeId,
        rangeLabel: lastCfg.rangeLabel,
        sid: lastCfg.sid,
      });
      return;
    }
    if (data === 'fbtools:change_source') {
      await renderFbTools2oo9Ranges(chatId, uid, 0, true, msgId);
      return;
    }

    if (data === 'menu:stop') {
      const run = activeRuns.get(uid);
      if (run?.running) {
        run.abortRequested = true;
        await sendMessage(chatId, '🛑 Stopping your active batch run...', {
          inline_keyboard: [[btnNav('⬅️ Main Menu', 'menu:home')]],
        });
      } else {
        await sendMessage(chatId, 'ℹ️ No active batch run is currently running.', {
          inline_keyboard: [[btnNav('⬅️ Main Menu', 'menu:home')]],
        });
      }
      return;
    }

    if (data.startsWith('admin:')) {
      if (!isAdmin) {
        await sendMessage(chatId, '⛔ Admin access only.', {
          inline_keyboard: [[btnNav('⬅️ Main Menu', 'menu:home')]],
        });
        return;
      }
      if (data === 'admin:home') {
        promptSessions.delete(uid);
        await renderAdminHome(chatId, msgId);
        return;
      }
      if (data === 'admin:set_kup_keys') {
        promptSessions.set(uid, { kind: 'awaiting_admin_kup_keys' });
        await sendMessage(
          chatId,
          `🔑 <b>ADMIN: KUP SMS API KEY এড করুন</b>\n${DIVIDER}\nআপনার KUP SMS <code>mauthapi</code> Key নিচে পাঠান (একাধিক Key দিতে চাইলে প্রতি লাইনে ১টি করে দিন)।\n\nসব ইউজার এই API থেকেই নাম্বার ও OTP পাবে। বাতিল করতে নিচের বাটনে চাপুন বা ডিফল্টে ফিরতে <code>-</code> পাঠান:`,
          { inline_keyboard: [[btnBad('❌ বাতিল', 'admin:home')]] }
        );
        return;
      }
      if (data === 'admin:clear_kup_keys') {
        writeSettings({ kupApiKeys: [] });
        fbTools2oo9RangeCache.clear();
        pushBotLog(`Admin ${uid} cleared custom KUP SMS API keys`);
        await renderAdminHome(chatId, msgId);
        return;
      }
      if (data === 'admin:kup_test') {
        const probe = await checkHbxRemoteStatus(resolveHbx2oo9Keys(readSettings()));
        await renderAdminHome(chatId, msgId, probe);
        return;
      }
      if (data === 'admin:set_proxies') {
        promptSessions.set(uid, { kind: 'awaiting_admin_proxies' });
        await sendMessage(
          chatId,
          [
            `🌐 <b>ADMIN: গ্লোবাল প্রক্সি / রোটেটিং প্রক্সি এড করুন</b>`,
            DIVIDER,
            `প্রতি লাইনে ১টি করে HTTP/HTTPS/SOCKS4/SOCKS5 অথবা Rotating Residential প্রক্সি পাঠান:`,
            `• <code>http://user:pass@host:port</code>`,
            `• <code>socks5://user:pass@host:port</code>`,
            `• <code>ip:port:user:pass</code> বা <code>ip:port</code>`,
            ``,
            `সব প্রক্সি মুছে ফেলতে <code>-</code> পাঠান।`,
          ].join('\n'),
          { inline_keyboard: [[btnBad('❌ বাতিল', 'admin:home')]] }
        );
        return;
      }
      if (data === 'admin:set_proxy_api') {
        promptSessions.set(uid, { kind: 'awaiting_admin_proxy_api' });
        await sendMessage(
          chatId,
          [
            `🔗 <b>ADMIN: DYNAMIC PROXY API URL সেট করুন</b>`,
            DIVIDER,
            `এমন একটি HTTP/HTTPS API লিংক পাঠান যেখান থেকে প্রক্সি লিস্ট (Plain Text বা JSON) পাওয়া যায়।`,
            `বট প্রতি ১ মিনিটে এই API থেকে নতুন প্রক্সি সিঙ্ক করে রোটেশন করবে।`,
            ``,
            `Proxy API মুছতে <code>-</code> পাঠান।`,
          ].join('\n'),
          { inline_keyboard: [[btnBad('❌ বাতিল', 'admin:home')]] }
        );
        return;
      }
      if (data === 'admin:rotate_ip_now') {
        const curSt = readSettings();
        if (curSt.proxyApiUrl) {
          await syncProxiesFromApiUrl(curSt.proxyApiUrl);
        }
        const pool = readGlobalProxies();
        rotateOutboundIpState('manual', pool);
        await fetchActiveExitIp(autoIpRotator.activeProxy, autoIpRotator.ipFamily);
        pushBotLog(`Admin ${uid} manually rotated IP -> Cycle ${autoIpRotator.cycleStep}/${autoIpRotator.cycleMax}, ExitIP=${autoIpRotator.currentExitIp || 'Unknown'}`);
        await renderAdminHome(chatId, msgId);
        return;
      }
      if (data === 'admin:toggle_ip_rotate') {
        const cur = readSettings().autoIpRotate !== false;
        writeSettings({ autoIpRotate: !cur });
        pushBotLog(`Admin ${uid} toggled 1-min auto IP rotation -> ${!cur ? 'ON' : 'OFF'}`);
        await renderAdminHome(chatId, msgId);
        return;
      }
      if (data === 'admin:clear_proxies') {
        writeGlobalProxies([]);
        writeSettings({ proxyApiUrl: '' });
        autoIpRotator.proxyPoolOffset = 0;
        autoIpRotator.activeProxy = null;
        autoIpRotator.apiSyncCount = 0;
        autoIpRotator.apiSyncErr = '';
        await fetchActiveExitIp(null, autoIpRotator.ipFamily);
        pushBotLog(`Admin ${uid} cleared proxies and Proxy API URL`);
        await renderAdminHome(chatId, msgId);
        return;
      }
      const parts = data.split(':');
      if (parts.length === 3 && (parts[1] === 'approve' || parts[1] === 'block')) {
        const targetId = parts[2];
        const map = readUsersMap();
        if (targetId && map[targetId]) {
          map[targetId].status = parts[1] === 'approve' ? 'approved' : 'blocked';
          writeUsersMap(map);
          pushBotLog(`Admin ${parts[1]}d Telegram user ${targetId}`);
          await sendMessage(
            targetId,
            parts[1] === 'approve'
              ? `✅ <b>Your ${escapeHtml(st.brandName || DEFAULT_BRAND_NAME)} bot access has been approved!</b>\nTap below to open FB Tools:`
              : `🚫 Your bot access request was declined.`,
            parts[1] === 'approve' ? { inline_keyboard: [[btnOk('🛠 FB Tools', 'menu:fb_tools')]] } : undefined
          );
        }
        await renderAdminHome(chatId, msgId);
      }
    }
  }

  let lastPollBeatAt = Date.now();
  let pollWatchdogTimer = null;
  let pollActive = false;

  async function pollLoop() {
    if (pollActive) return;
    pollActive = true;
    try {
      while (running) {
        lastPollBeatAt = Date.now();
        try {
          pollAbort = new AbortController();
          const res = await tgCall('getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] }, pollAbort.signal);
          lastPollBeatAt = Date.now();
          if (!running) break;

          if (!res.ok) {
            lastError = res.description || 'Polling error';
            connected = false;
            let waitMs = 2000;
            const lowErr = lastError.toLowerCase();
            if (res.error_code === 429) {
              const retryAfter = Number(res.parameters?.retry_after || 20);
              waitMs = Math.min(35000, Math.max(5000, (retryAfter + 1) * 1000));
            } else if (lowErr.includes('webhook')) {
              await tgCall('deleteWebhook', { drop_pending_updates: false }, undefined, { noRetry: true }).catch(() => {});
              waitMs = 1500;
            } else if (lowErr.includes('conflict')) {
              waitMs = 4000;
            }
            await new Promise((r) => setTimeout(r, waitMs));
            continue;
          }

          connected = true;
          lastError = '';
          const updates = Array.isArray(res.result) ? res.result : [];
          for (const upd of updates) {
            offset = upd.update_id + 1;
            const task = upd.message
              ? processMessage(upd.message)
              : upd.callback_query
              ? processCallback(upd.callback_query)
              : Promise.resolve();
            Promise.resolve(task).catch((err) => {
              pushBotLog(`Update error: ${err instanceof Error ? err.message : 'unknown'}`);
            });
          }
        } catch (innerErr) {
          if (!running) break;
          lastError = innerErr instanceof Error ? innerErr.message : 'Polling loop error';
          connected = false;
          pushBotLog(`[POLL-RECOVER] ${lastError}`);
          await new Promise((r) => setTimeout(r, 2500));
        }
      }
    } finally {
      pollActive = false;
    }
  }

  async function start() {
    let me = null;
    for (let attempt = 1; ; attempt++) {
      me = await tgCall('getMe');
      if (me.ok && me.result) break;
      const errCode = Number(me?.error_code || 0);
      if (errCode === 401 || errCode === 404) {
        throw new Error(me?.description || `Invalid bot token (${errCode})`);
      }
      const waitMs = errCode === 429
        ? Math.min(35000, Math.max(5000, (Number(me?.parameters?.retry_after || 15) + 1) * 1000))
        : 3000;
      pushBotLog(`[WARN] getMe attempt ${attempt} failed: ${me?.description || 'unknown'}. Retrying in ${Math.round(waitMs / 1000)}s...`);
      await new Promise((r) => setTimeout(r, waitMs));
    }

    botInfo = { id: me.result.id, username: me.result.username || '', firstName: me.result.first_name || 'Bot' };
    running = true;
    connected = true;
    lastError = '';
    startedAt = Date.now();
    pushBotLog(`Standalone bot online as @${botInfo.username} (Admin ID: ${readSettings().adminId}, Data: ${DATA_ROOT})`);

    (async () => {
      const initSt = readSettings();
      autoIpRotator.enabled = initSt.autoIpRotate !== false;
      await probeHostIpFamilies();
      if (initSt.proxyApiUrl) {
        await syncProxiesFromApiUrl(initSt.proxyApiUrl);
      }
      const pool = readGlobalProxies();
      if (pool.length > 0) {
        autoIpRotator.activeProxy = selectSmartProxy(pool, autoIpRotator.proxyPoolOffset, null, 'rotate', null);
      }
      await fetchActiveExitIp(autoIpRotator.activeProxy, autoIpRotator.ipFamily);
      pushBotLog(
        `[IP-ROTATOR] Ready • 1-Min Auto=${autoIpRotator.enabled ? 'ON' : 'OFF'} • Cycle 1/${autoIpRotator.cycleMax} • IPv6=${autoIpRotator.ipv6Available ? 'ON' : 'OFF'} • Proxies=${pool.length} • ExitIP=${autoIpRotator.currentExitIp || 'Unknown'}`
      );
    })().catch(() => {});

    if (ipRotatorTimer) clearInterval(ipRotatorTimer);
    ipRotatorTimer = setInterval(async () => {
      if (!running) return;
      const curSt = readSettings();
      autoIpRotator.enabled = curSt.autoIpRotate !== false;
      if (!autoIpRotator.enabled) return;
      try {
        if (curSt.proxyApiUrl) {
          await syncProxiesFromApiUrl(curSt.proxyApiUrl);
        }
        const pool = readGlobalProxies();
        rotateOutboundIpState('auto-1min', pool);
        await fetchActiveExitIp(autoIpRotator.activeProxy, autoIpRotator.ipFamily);
        pushBotLog(
          `[IP-ROTATOR] 1-Min Rotate • Cycle ${autoIpRotator.cycleStep}/${autoIpRotator.cycleMax} • Route=${autoIpRotator.activeProxy ? 'Proxy' : `Direct IPv${autoIpRotator.ipFamily}`} • ExitIP=${autoIpRotator.currentExitIp || 'Unknown'}`
        );
      } catch (err) {
        pushBotLog(`[IP-ROTATOR] Tick error: ${err instanceof Error ? err.message : 'unknown'}`);
      }
    }, 60 * 1000);

    setTimeout(() => {
      if (!running) return;
      tgCall('setMyCommands', {
        commands: [
          { command: 'start', description: 'Open main control dashboard' },
          { command: 'fbtools', description: 'FB Tools (KUP SMS Auto Creator & Live OTP Watcher)' },
          { command: 'fbcheck', description: 'FB Check (Check up to 1000 numbers)' },
          { command: 'accounts', description: 'View & export ready accounts' },
          { command: 'admin', description: 'Admin Panel' },
          { command: 'cancel', description: 'Cancel active prompt input' },
        ],
      }, undefined, { noRetry: true }).catch(() => {});
    }, 5000);
    const launchPoll = () => {
      pollLoop().catch((err) => {
        lastError = err instanceof Error ? err.message : 'Loop error';
        connected = false;
        pushBotLog(`Polling crashed, restarting in 3s: ${lastError}`);
        if (running) setTimeout(launchPoll, 3000);
      });
    };
    launchPoll();

    if (pollWatchdogTimer) clearInterval(pollWatchdogTimer);
    pollWatchdogTimer = setInterval(() => {
      if (!running) return;
      const staleMs = Date.now() - lastPollBeatAt;
      if (staleMs > 75000) {
        pushBotLog(`[WATCHDOG] Polling stalled ${Math.round(staleMs / 1000)}s — aborting & recovering...`);
        lastPollBeatAt = Date.now();
        if (pollAbort) {
          try { pollAbort.abort(); } catch {}
        }
        if (!pollActive) launchPoll();
      }
    }, 30 * 1000);
  }

  function stop() {
    running = false;
    connected = false;
    if (pollWatchdogTimer) {
      clearInterval(pollWatchdogTimer);
      pollWatchdogTimer = null;
    }
    if (ipRotatorTimer) {
      clearInterval(ipRotatorTimer);
      ipRotatorTimer = null;
    }
    if (pollAbort) {
      pollAbort.abort();
      pollAbort = null;
    }
    pushBotLog('Bot stopped cleanly.');
  }

  function statusSummary() {
    return {
      ok: running && connected,
      running,
      connected,
      bot: botInfo ? `@${botInfo.username}` : null,
      uptimeSec: startedAt ? Math.floor((Date.now() - startedAt) / 1000) : 0,
      lastError: lastError || undefined,
    };
  }

  return { start, stop, statusSummary };
}

// ----------------------------------------------------------------------------
// 7. Entrypoint (Env / CLI / Interactive Prompt + Optional Health HTTP)
// ----------------------------------------------------------------------------
async function resolveToken() {
  const DEFAULT_BOT_TOKEN = '9048455612:AAFaCQpaS9Ogt_m0Vr7yWfH90FG6lgwaXlk';
  const direct = (CLI.token || process.env.TELEGRAM_BOT_TOKEN || DEFAULT_BOT_TOKEN).trim();
  if (direct) return direct;

  if (!process.stdin.isTTY) {
    console.error('[FbTools] ERROR: TELEGRAM_BOT_TOKEN is missing.');
    console.error('Set environment variable or pass --token=YOUR_BOT_TOKEN');
    process.exit(1);
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise((res) => rl.question(q, res));
  const token = (await ask('Enter TELEGRAM_BOT_TOKEN: ')).trim();
  rl.close();
  if (!token) {
    console.error('Bot token is required.');
    process.exit(1);
  }
  return token;
}

async function acquireSingleInstanceLock() {
  try {
    if (fs.existsSync(FILES.pidFile)) {
      const oldPid = Number(fs.readFileSync(FILES.pidFile, 'utf-8').trim());
      if (Number.isInteger(oldPid) && oldPid > 1 && oldPid !== process.pid) {
        let alive = false;
        try {
          process.kill(oldPid, 0);
          alive = true;
        } catch {
          alive = false;
        }
        if (alive) {
          appendDebugLog(`[INFO] Taking over from previous local bot instance PID ${oldPid}`);
          try { process.kill(oldPid, 'SIGTERM'); } catch {}
          for (let w = 0; w < 15; w++) {
            await new Promise((r) => setTimeout(r, 120));
            try {
              process.kill(oldPid, 0);
            } catch {
              alive = false;
              break;
            }
          }
          if (alive) {
            try { process.kill(oldPid, 'SIGKILL'); } catch {}
            await new Promise((r) => setTimeout(r, 200));
          }
        }
      }
    }
    fs.writeFileSync(FILES.pidFile, String(process.pid), 'utf-8');
  } catch {
    // ignore
  }
}

function releaseSingleInstanceLock() {
  try {
    if (fs.existsSync(FILES.pidFile)) {
      const curPid = Number(fs.readFileSync(FILES.pidFile, 'utf-8').trim());
      if (curPid === process.pid) fs.unlinkSync(FILES.pidFile);
    }
  } catch {
    // ignore
  }
}

async function main() {
  if (!CLI.diag) {
    await acquireSingleInstanceLock();
    syncToDataDb();
  }

  const curlStatus = await checkCurlAvailable();
  if (!curlStatus.ok) {
    console.warn('[fbtoolbot] WARNING: `curl` binary not found. Direct fetch still works, but proxy support requires curl.');
  }

  if (CLI.diag) {
    console.log('[fbtoolbot] Runtime Environment Check:');
    console.log('  Node.js  :', process.version, `(${process.platform}/${process.arch})`);
    console.log('  curl     :', curlStatus.ok ? `OK (${curlStatus.version})` : 'MISSING');
    console.log('  Data Dir :', DATA_ROOT);
    const diag = await runDiagnoseFor({ ...DEFAULT_CONFIG }, normalizeBaseCookiesRaw(''), null);
    console.log('  FB Probe :', diag.tokenOk ? `TOKEN OK (${diag.src})` : 'NO TOKEN');
    console.log('  FB GQL   :', diag.gqlOk ? `OK (${diag.gqlInfo})` : `ERR (${diag.gqlInfo})`);
    console.log('  PX Bytes :', formatBytes(proxyTrafficStats.txBytes + proxyTrafficStats.rxBytes));
    console.log('  Trace    :', diag.trace.join(' | '));
    process.exit(diag.tokenOk ? 0 : 1);
  }

  const token = await resolveToken();
  const bot = createStandaloneBot(token);

  const portVal = Number(CLI.port || process.env.PORT || 3000);
  let server = null;
  if (Number.isInteger(portVal) && portVal > 0 && portVal <= 65535) {
    server = http.createServer((req, res) => {
      const summary = bot.statusSummary();
      const rawUrl = req.url || '/';
      const cleanPath = rawUrl.split('?')[0];

      // UptimeRobot / Cron-job health check endpoints
      if (['/ping', '/health', '/uptime', '/status', '/api/status'].includes(cleanPath)) {
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
        });
        res.end(JSON.stringify({
          status: 'OK',
          uptimeSec: summary.uptimeSec,
          bot: summary.bot,
          connected: summary.connected,
          ipRotator: {
            enabled: autoIpRotator.enabled,
            cycle: `${autoIpRotator.cycleStep}/${autoIpRotator.cycleMax}`,
            rotations: autoIpRotator.rotationCount,
            ipFamily: autoIpRotator.ipFamily,
            ipv6Available: autoIpRotator.ipv6Available,
            currentExitIp: autoIpRotator.currentExitIp || null,
            proxiesCount: readGlobalProxies().length,
          },
          timestamp: new Date().toISOString(),
          message: 'UptimeRobot keep-alive ping received. Bot is running 24/7!'
        }));
        return;
      }

      if (req.method === 'HEAD') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end();
        return;
      }

      if (cleanPath === '/' || cleanPath === '/index.html') {
        const htmlPath = path.join(BOT_DIR, 'index.html');
        if (fs.existsSync(htmlPath)) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(fs.readFileSync(htmlPath, 'utf-8'));
          return;
        }
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(summary));
    });

    server.on('error', (err) => {
      console.warn(`[fbtoolbot] Health HTTP server disabled (${err.code || err.message})`);
      appendDebugLog(`[WARN] Health HTTP server error: ${err.code || err.message}`);
    });
    server.listen(portVal, '0.0.0.0', () => {
      console.log(`[fbtoolbot] Health/Uptime HTTP server listening on 0.0.0.0:${portVal}`);
      appendDebugLog(`[INFO] Health/Uptime HTTP server listening on port ${portVal}`);
    });
  }

  // Auto Keep-Alive Self-Pinger for Render / Cloud hosts
  const keepAliveTarget = process.env.RENDER_EXTERNAL_URL || process.env.KEEP_ALIVE_URL;
  setInterval(() => {
    if (Number.isInteger(portVal) && portVal > 0) {
      http.get(`http://127.0.0.1:${portVal}/ping`, (pRes) => { pRes.resume(); }).on('error', () => {});
    }
    if (keepAliveTarget) {
      try {
        const rawTarget = keepAliveTarget.startsWith('http') ? keepAliveTarget : `https://${keepAliveTarget}`;
        const pingUrl = new URL('/ping', rawTarget).toString();
        const clientMod = pingUrl.startsWith('https') ? https : http;
        clientMod.get(pingUrl, (pRes) => {
          pRes.resume();
        }).on('error', () => {});
      } catch {}
    }
  }, 4 * 60 * 1000);

  await bot.start();

  const shutdown = () => {
    bot.stop();
    if (server) server.close();
    releaseSingleInstanceLock();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('exit', releaseSingleInstanceLock);
  process.on('uncaughtException', (err) => {
    appendDebugLog(`[WARN] UncaughtException: ${err instanceof Error ? err.message : String(err)}`);
  });
  process.on('unhandledRejection', (err) => {
    appendDebugLog(`[WARN] UnhandledRejection: ${err instanceof Error ? err.message : String(err)}`);
  });
}

await main();
})().catch((err) => {
  console.error('[fbtoolbot] Fatal error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
