# Google Chat for Linux

An unofficial, native-feeling Google Chat desktop client for Linux, packaged as a
single-file **AppImage**. It wraps the official `chat.google.com` web app in a
hardened Electron shell and adds the desktop integration Google leaves out.

> **Not affiliated with, endorsed by, or supported by Google.** Google Chat is a
> trademark of Google LLC. Use at your own risk and follow Google's Terms of
> Service.

## Features

- **Single AppImage** — no installation, no root, no dependencies to hunt down.
- **Persistent sign-in** — cookies and local storage survive restarts.
- **Tray integration** — unread badge on the tray icon, tooltip with the unread
  count, click to show/hide, close-to-tray and minimize-to-tray.
- **Native notifications** — desktop notifications with permission handling.
- **Remembers window state** — size, position and maximized state.
- **Zoom that sticks** — `Ctrl+Plus`, `Ctrl+-`, `Ctrl+0`; remembered per window.
- **System theme** — follows light/dark mode (or force either).
- **English by default** — the client starts in English regardless of system
  locale (the Google account's own language setting still wins inside Chat).
- **External links open in your browser**, Google domains stay in the app.
- **Autostart at login** — writes a standard XDG autostart entry.
- **Spell checking**, context-menu spelling suggestions and "add to dictionary".
- **Keyboard shortcuts** — reload, force reload, fullscreen, dev tools, quit.
- **Offline / error page** with a retry button.
- **Sandboxed page** — `contextIsolation`, no Node integration, no `webview`.
- **Sign-in compatible identity** — account pages see a Firefox user agent,
  because Google blocks Chromium shells that claim to be Chrome.
- **Quick reset** — sign out and clear all app data from the View menu.

## Install

Download the AppImage, then:

```bash
chmod +x Google-Chat-1.0.0-x86_64.AppImage
./Google-Chat-1.0.0-x86_64.AppImage
```

Optional desktop integration (menu entry, icon):

```bash
./Google-Chat-1.0.0-x86_64.AppImage --appimage-integrate
```

Some distributions no longer ship `libfuse2`. If the AppImage refuses to start,
either install `libfuse2` or run it extracted:

```bash
./Google-Chat-1.0.0-x86_64.AppImage --appimage-extract-and-run
```

## Build from source

Requirements: Node.js 22+ and npm. Everything else is downloaded by
`electron-builder`.

```bash
npm install
npm run pack:appimage     # -> dist/Google-Chat-1.0.0-x86_64.AppImage
```

Useful scripts:

| Command | What it does |
| --- | --- |
| `npm start` | Run the app from source (development) |
| `npm run pack:dir` | Unpacked build in `dist/linux-unpacked/` |
| `npm run pack:appimage` | Build the single-file AppImage |
| `scripts/build.sh` | Install deps if needed and build the AppImage |
| `scripts/make-icons.sh` | Regenerate PNG icons from `build/*.svg` (`rsvg-convert` required) |

## First run and signing in

1. Launch the AppImage. The Google sign-in page opens in the window (already
   signed-in users go straight to Chat).
2. Sign in with your Google account. The session is stored under
   `~/.config/Google Chat/` and is reused on later launches.
3. The client presents a Firefox user agent to Google's account pages on
   purpose. Google's sign-in rejects Chromium shells that claim to be Chrome,
   so this keeps the embedded sign-in flow working. If you still see
   "This browser or app may not be secure", update to the latest build and try
   `View → Reset application data…` before signing in again.

## Configuration

Preferences live in `~/.config/Google Chat/preferences.json` and are also
available from the **Preferences** menu:

| Key | Default | Meaning |
| --- | --- | --- |
| `closeToTray` | `true` | Closing the window hides it instead of quitting |
| `minimizeToTray` | `true` | Minimizing hides the window to the tray |
| `launchAtLogin` | `false` | Create an XDG autostart entry |
| `startHidden` | `false` | Start in the tray without showing the window |
| `notifications` | `true` | Allow desktop notifications |
| `spellcheck` | `true` | Enable spell checking |
| `theme` | `system` | `system`, `light` or `dark` |
| `zoomFactor` | `1` | Last used zoom factor |
| `window` | `{...}` | Saved size, position and maximized state |

The app also accepts `--hidden` to start in the tray.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+Shift+O` | Open/focus Google Chat |
| `Ctrl+R` | Reload |
| `Ctrl+Shift+R` | Force reload |
| `Ctrl+Plus` / `Ctrl+-` | Zoom in / out |
| `Ctrl+0` | Actual size |
| `F11` | Fullscreen |
| `F12` | Developer tools |
| `Ctrl+Q` | Quit |

## Troubleshooting

**`The SUID sandbox helper binary was found, but is not configured correctly`**

Your kernel has unprivileged user namespaces disabled. Enable them (preferred),
or start the app with `--no-sandbox` (less secure):

```bash
./Google-Chat-1.0.0-x86_64.AppImage --no-sandbox
```

**No tray icon**

GNOME needs an extension such as AppIndicator/KStatusNotifierItem. On desktops
without a tray, set `"closeToTray": false` in `preferences.json` so closing the
window quits the app.

**Notifications do not appear**

Check `Preferences → Enable notifications` and your desktop's notification
settings. Some desktops require the app to be launched from the menu entry
(generated by `--appimage-integrate`) for notifications to be attributed
correctly.

**Screen sharing / calls**

WebRTC media permissions are granted automatically. On Wayland, PipeWire screen
capture is enabled; make sure `xdg-desktop-portal` is running.

**Blank window or Google sign-in error**

Try `View → Clear cache and reload`, or `View → Reset application data…`. Make
sure the system clock is correct.

## How it works

The app is a small Electron main process plus a sandboxed preload bridge:

```
src/main.js       window, tray, menu, session policy, notifications, packaging glue
src/preload.js    read-only `gchatDesktop.getInfo()` bridge
src/store.js      JSON preference store with atomic writes
src/error.html    offline/error screen
build/            icons and desktop metadata
```

No Google APIs are used; the client loads the official web app and relies on
your existing Google session.

## License

MIT — see [LICENSE](LICENSE). "Google Chat" and the Google logo are trademarks
of Google LLC; this project ships an original icon and is not affiliated with
Google.
