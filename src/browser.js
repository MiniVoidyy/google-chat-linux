'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// Chromium-based browsers support --app and --remote-debugging-port (CDP).
// Everything else (Firefox, etc.) is launched directly with the URL and used
// in "simple" mode: no remote control, no unread badge, no auto sign-in.
const CHROMIUM_PATTERNS = /chrom(e|ium)|brave|edge|vivaldi|thorium|opera/i;

const CANDIDATES = [
  { command: 'google-chrome', name: 'Google Chrome' },
  { command: 'google-chrome-stable', name: 'Google Chrome' },
  { command: 'chromium', name: 'Chromium' },
  { command: 'chromium-browser', name: 'Chromium' },
  { command: 'ungoogled-chromium', name: 'Chromium' },
  { command: 'brave-browser', name: 'Brave' },
  { command: 'brave', name: 'Brave' },
  { command: 'microsoft-edge', name: 'Microsoft Edge' },
  { command: 'microsoft-edge-stable', name: 'Microsoft Edge' },
  { command: 'vivaldi', name: 'Vivaldi' },
  { command: 'vivaldi-stable', name: 'Vivaldi' },
  { command: 'thorium-browser', name: 'Thorium' },
  { command: 'opera', name: 'Opera' },
  { command: 'opera-browser', name: 'Opera' },
  { command: 'firefox', name: 'Firefox' },
  { command: 'firefox-esr', name: 'Firefox ESR' }
];

const KNOWN_PATHS = [
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/opt/google/chrome/chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
  '/snap/bin/chromium-browser',
  '/usr/bin/ungoogled-chromium',
  '/usr/bin/brave-browser',
  '/usr/bin/brave',
  '/opt/brave.com/brave/brave',
  '/snap/bin/brave',
  '/usr/bin/microsoft-edge',
  '/usr/bin/microsoft-edge-stable',
  '/usr/bin/vivaldi',
  '/usr/bin/vivaldi-stable',
  '/usr/bin/thorium-browser'
];

const FLATPAK_APPS = [
  { id: 'com.google.Chrome', name: 'Google Chrome' },
  { id: 'org.chromium.Chromium', name: 'Chromium' },
  { id: 'com.brave.Browser', name: 'Brave' },
  { id: 'com.microsoft.Edge', name: 'Microsoft Edge' },
  { id: 'com.vivaldi.Vivaldi', name: 'Vivaldi' },
  { id: 'org.mozilla.firefox', name: 'Firefox' }
];

let flatpakCache;

function isExecutable(file) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) return false;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findOnPath(command) {
  const dirs = (process.env.PATH || '').split(path.delimiter);
  for (const dir of dirs) {
    if (!dir) continue;
    const file = path.join(dir, command);
    if (isExecutable(file)) return file;
  }
  return null;
}

function versionOf(command, argsPrefix = []) {
  try {
    return execFileSync(command, [...argsPrefix, '--version'], {
      encoding: 'utf8',
      timeout: 4000,
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch {
    return '';
  }
}

function isChromium(name, version = '') {
  return CHROMIUM_PATTERNS.test(`${name} ${version}`);
}

function flatpakApps() {
  if (flatpakCache !== undefined) return flatpakCache;

  const flatpak = findOnPath('flatpak');
  if (!flatpak) {
    flatpakCache = [];
    return flatpakCache;
  }

  try {
    const output = execFileSync(flatpak, ['list', '--app', '--columns=application'], {
      encoding: 'utf8',
      timeout: 4000,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const installed = new Set(output.split('\n').map((line) => line.trim()).filter(Boolean));
    flatpakCache = FLATPAK_APPS
      .filter((app) => installed.has(app.id))
      .map((app) => ({
        command: flatpak,
        argsPrefix: ['run', app.id],
        name: app.name,
        id: app.id,
        kind: 'flatpak'
      }));
  } catch {
    flatpakCache = [];
  }

  return flatpakCache;
}

function browserFromPath(file, name) {
  if (!isExecutable(file)) return null;
  const version = versionOf(file);
  return {
    command: file,
    argsPrefix: [],
    name: name || path.basename(file),
    version: version || '',
    kind: 'native',
    chromium: isChromium(name || path.basename(file), version)
  };
}

function browserFromFlatpak(id) {
  const flatpak = findOnPath('flatpak');
  if (!flatpak) return null;
  const version = versionOf(flatpak, ['run', id]);
  if (!version) return null;
  return {
    command: flatpak,
    argsPrefix: ['run', id],
    name: (FLATPAK_APPS.find((app) => app.id === id) || {}).name || id,
    id,
    version,
    kind: 'flatpak',
    chromium: isChromium(id, version)
  };
}

function findAllBrowsers(preferred) {
  const found = [];
  const seen = new Set();

  const push = (browser) => {
    if (!browser) return;
    const key = `${browser.command}\u0000${browser.argsPrefix.join(' ')}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push(browser);
  };

  if (preferred) {
    if (preferred.includes(path.sep)) {
      push(browserFromPath(preferred, path.basename(preferred)));
    } else if (preferred.includes('.')) {
      push(browserFromFlatpak(preferred));
    } else {
      push(browserFromPath(findOnPath(preferred) || '', preferred));
    }
  }

  for (const candidate of CANDIDATES) {
    const file = findOnPath(candidate.command);
    if (file) push(browserFromPath(file, candidate.name));
  }

  for (const file of KNOWN_PATHS) {
    if (fs.existsSync(file)) push(browserFromPath(file, path.basename(file)));
  }

  for (const app of flatpakApps()) push(app);

  return found;
}

function findBrowser(preferred) {
  return findAllBrowsers(preferred)[0] || null;
}

module.exports = { findAllBrowsers, findBrowser, isChromium };
