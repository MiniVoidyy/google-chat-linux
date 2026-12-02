'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const WebSocket = require('ws');

function getJson(port, pathname, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const request = http.get({
      host: '127.0.0.1',
      port,
      path: pathname,
      timeout
    }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => {
        if (response.statusCode !== 200) {
          reject(new Error(`HTTP ${response.statusCode} for ${pathname}`));
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch (error) {
          reject(error);
        }
      });
    });
    request.on('timeout', () => request.destroy(new Error('Request timed out')));
    request.on('error', reject);
  });
}

function readDevToolsPort(profileDir) {
  const file = path.join(profileDir, 'DevToolsActivePort');
  try {
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
    const port = parseInt(lines[0], 10);
    if (!Number.isInteger(port) || port <= 0) return null;
    return { port, browserPath: lines[1] || '' };
  } catch {
    return null;
  }
}

async function waitForDevTools(profileDir, timeout = 25000) {
  const deadline = Date.now() + timeout;

  while (Date.now() < deadline) {
    const info = readDevToolsPort(profileDir);
    if (info) {
      try {
        await getJson(info.port, '/json/version', 1500);
        return info;
      } catch {
        // The port file can appear before the endpoint is listening.
      }
    }
    await delay(200);
  }

  throw new Error('The browser did not expose its debugging port in time.');
}

class Cdp {
  constructor(url) {
    this.url = url;
    this.socket = null;
    this.nextId = 1;
    this.pending = new Map();
    this.closed = true;
  }

  connect(timeout = 10000) {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(this.url, {
        perMessageDeflate: false,
        handshakeTimeout: timeout
      });

      const timer = setTimeout(() => {
        socket.terminate();
        reject(new Error('Timed out connecting to the browser.'));
      }, timeout);

      socket.once('open', () => {
        clearTimeout(timer);
        this.socket = socket;
        this.closed = false;
        resolve(this);
      });

      socket.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });

      socket.on('message', (data) => {
        let message;
        try {
          message = JSON.parse(data.toString());
        } catch {
          return;
        }

        if (!message.id) return;
        const entry = this.pending.get(message.id);
        if (!entry) return;
        this.pending.delete(message.id);
        if (message.error) entry.reject(new Error(message.error.message || 'CDP error'));
        else entry.resolve(message.result);
      });

      socket.on('close', () => {
        this.closed = true;
        for (const entry of this.pending.values()) {
          entry.reject(new Error('The browser connection closed.'));
        }
        this.pending.clear();
      });
    });
  }

  send(method, params = {}, timeout = 10000) {
    if (!this.socket || this.closed) {
      return Promise.reject(new Error('The browser connection is not open.'));
    }

    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP command ${method} timed out.`));
      }, timeout);

      this.pending.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); reject(error); }
      });

      try {
        this.socket.send(JSON.stringify({ id, method, params }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  close() {
    if (this.socket) {
      try { this.socket.close(); } catch {}
    }
    this.socket = null;
    this.closed = true;
  }
}

async function connectPage(port) {
  const targets = await getJson(port, '/json/list', 3000);
  const pages = targets.filter((target) => target.type === 'page' && target.webSocketDebuggerUrl);
  const page =
    pages.find((target) => target.url.startsWith('https://chat.google.com')) ||
    pages.find((target) => target.url.startsWith('https://accounts.google.com')) ||
    pages.find((target) => target.url.startsWith('https://workspace.google.com')) ||
    pages[0];

  if (!page) throw new Error('The browser did not open a page.');

  const cdp = new Cdp(page.webSocketDebuggerUrl);
  await cdp.connect();
  return { cdp, target: page };
}

async function connectBrowser(port) {
  const version = await getJson(port, '/json/version', 3000);
  if (!version.webSocketDebuggerUrl) throw new Error('The browser did not expose a debugger endpoint.');
  const cdp = new Cdp(version.webSocketDebuggerUrl);
  await cdp.connect();
  return cdp;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = {
  Cdp,
  connectBrowser,
  connectPage,
  delay,
  getJson,
  readDevToolsPort,
  waitForDevTools
};
