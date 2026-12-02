'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  closeToTray: true,
  minimizeToTray: true,
  launchAtLogin: false,
  startHidden: false,
  notifications: true,
  spellcheck: true,
  theme: 'system',
  zoomFactor: 1,
  window: {
    width: 1200,
    height: 860,
    maximized: false
  }
};

class Store {
  constructor(file) {
    this.file = file;
    this.data = this.load();
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return {
        ...DEFAULTS,
        ...raw,
        window: { ...DEFAULTS.window, ...(raw.window || {}) }
      };
    } catch {
      return JSON.parse(JSON.stringify(DEFAULTS));
    }
  }

  get(key) {
    return this.data[key];
  }

  set(key, value) {
    this.data[key] = value;
    this.save();
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const temporary = `${this.file}.tmp`;
      fs.writeFileSync(temporary, `${JSON.stringify(this.data, null, 2)}\n`);
      fs.renameSync(temporary, this.file);
    } catch (error) {
      console.error('Could not save preferences', error);
    }
  }
}

module.exports = { Store, DEFAULTS };
