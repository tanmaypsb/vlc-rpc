# VLC RPC

[**VLC RPC**](https://github.com/tanmaypsb/vlc-rpc) by **xaiden aka Tanmay** is an unofficial Discord Rich Presence integration for VLC Media Player. It is independent of VideoLAN and Discord.

Open media in VLC as usual. VLC RPC reads playback state from VLC over loopback HTTP and publishes the title, artwork and progress to Discord Desktop. It clears the activity when playback stops.

## Download v2.0.0 for Windows 11 x64

Choose one package. Both include Node.js 24.24.0 and the required dependencies.

- [Windows installer](https://github.com/tanmaypsb/vlc-rpc/releases/download/v2.0.0/vlc-rpc-2.0.0-win-x64-setup.exe) — per-user installation, optional startup and uninstaller.
- [Portable ZIP](https://github.com/tanmaypsb/vlc-rpc/releases/download/v2.0.0/vlc-rpc-2.0.0-win-x64-portable.zip) — extract to a private folder and run the included launcher.
- [SHA256SUMS.txt](https://github.com/tanmaypsb/vlc-rpc/releases/download/v2.0.0/SHA256SUMS.txt) — verify the download before running it.

**Both packages are unsigned.** Windows SmartScreen may show an unknown publisher warning. See the [v2.0.0 release notes](https://github.com/tanmaypsb/vlc-rpc/releases/tag/v2.0.0) for verification results and limitations.

## Features

- **Normal VLC launches**: Works with ordinary File Explorer launches after a one-time, consent-based loopback HTTP setup.
- **Silent background operation**: Detached mode is the default; runs with no console window and prevents duplicate instances via a PID lockfile.
- **Dependency-free Discord IPC**: Custom framed IPC transport with UTF-8-safe decoding, nonce-correlated acknowledgements, ping/pong, generation isolation, and bounded exponential reconnect backoff (`1s`–`30s`).
- **Acknowledged activity publisher**: Retains the latest desired state while disconnected, republishes after `READY`, prevents stale acknowledgements from suppressing newer states, and explicitly clears presence on stop/pause grace.
- **Clean video titles & privacy**: Strips paths, URL query parameters, extensions, and release/codec/audio tags while preserving movie titles and release years (e.g., `The Witch (2015) 1080p BluRay ORG. [Dual Audio].mkv` → `The Witch (2015)`). TV episode patterns (`SxxEyy`, `SxEE`, `Exx`) are parsed cleanly.
- **Offline artwork by default**: External metadata and artwork provider requests are disabled by default (`offlineArtwork: true`).
- **Loopback HTTP**: Setup configures VLC HTTP on `127.0.0.1` (or `localhost`/`::1`) with a unique auto-generated password.

## Requirements

- Windows 11 x64 for the tested desktop integration and standalone packages.
- [VLC Media Player](https://www.videolan.org/)
- [Discord Desktop](https://discord.com/)
- The standalone installer and ZIP run without a separate Node.js, npm, Git, Python or WSL installation.

## Installation (Windows)

Choose one deployment per VLC profile. Close VLC before changing its settings. If another copy already monitors VLC, check which copy owns the startup shortcut and which password matches VLC before switching.

Check the downloaded file against the corresponding line in `SHA256SUMS.txt` using `Get-FileHash -Algorithm SHA256 <file>`.

### Option 1: Portable ZIP (no installer required)

1. Extract `vlc-rpc-2.0.0-win-x64-portable.zip` to a folder of your choice (spaces in paths are supported).
2. Open PowerShell in the extracted folder. Preview setup, then apply it only if you want to enable HTTP and single-instance mode. The first command creates the RPC config if missing. Applying backs up an existing `%APPDATA%\vlc\vlcrc`.
   ```powershell
   .\runtime\node.exe scripts\setup-vlc-http.js --dry-run
   .\runtime\node.exe scripts\setup-vlc-http.js --apply
   ```
3. Optional — start silently at Windows sign-in:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\manage-startup.ps1 -Action Enable
   ```
4. Double-click `scripts\start-hidden.vbs`, then open your media in VLC. To upgrade, stop the old copy and disable its startup shortcut if enabled. Extract to a new folder, copy your private `config` directory into it and enable startup there if desired.

### Option 2: Inno Setup Installer

Run `vlc-rpc-2.0.0-win-x64-setup.exe` as your normal Windows user. The default location is `%LOCALAPPDATA%\Programs\vlc-rpc`. Select VLC setup to enable loopback HTTP and single-instance mode. Select startup to launch silently at sign-in. Both options start unchecked on a fresh installation. The installer remembers task choices on upgrades.

Launch from the Start menu or select the final launch option. To upgrade, run the newer installer in the same directory. Setup stops its own background instance and retains `%APPDATA%\vlc-rpc`. Use Windows **Settings → Apps → Installed apps** to uninstall. Close VLC first so it can save its settings before restoration. The uninstaller removes its own shortcut and restores managed settings that still match the applied values. User configuration and backups remain available.

### From source for development

The regression suite runs on Linux and native Windows. Live VLC and Discord Desktop integration was verified on Windows 11 x64.

```bash
git clone https://github.com/tanmaypsb/vlc-rpc.git
cd vlc-rpc
npm ci
npm test
node scripts/setup-vlc-http.js --dry-run
node scripts/setup-vlc-http.js --apply
node src/app.js
```

## Configuration

- **Installed mode**: `%APPDATA%\vlc-rpc\config.js`
- **Portable mode** (contains `portable.flag`) or existing local `config/config.js`: `<app-dir>\config\config.js`
- **Custom override**: set environment variable `VLC_RPC_CONFIG_DIR`.

### Discord application and upgrades

VLC RPC uses the **VLC Media Player** Discord application with ID `1587782780748832932`. On load, version 2.0.0 maps the inherited default ID to this application in memory. It preserves the original JavaScript file, including credentials, comments and custom IDs. Existing settings take effect on the next launch.

The standard artwork is `vlc`, including for YouTube and other network playback. Supported playback icons are `playing`, `paused` and `stopped`. Unknown states omit the small image. Normal playback stop clears presence. Legacy icon variants fall back to the VLC artwork. Optional online providers can supply external artwork URLs.

### Key defaults

- `rpc.detached: true` — monitors VLC launched normally by you.
- `rpc.offlineArtwork: true` — disables external artwork/metadata requests.
- `rpc.showStopped: false` — clears Discord presence when playback stops.
- `rpc.sleepTime: 30000` — clears presence after 30 seconds paused.
- `rpc.updateInterval: 1000` — polls VLC every second (single-flight).
- `vlc.address: "127.0.0.1"`, `vlc.port: 8080`, `vlc.password: "<auto-generated>"` — loopback-only HTTP.

### Rollback and portable removal

Stop the running copy and close VLC first. Use selective restore for normal removal. Full rollback replaces the entire VLC settings file, including changes made since the backup. After restoring, remove the portable directory when you no longer need its configuration.

```powershell
# Stop this deployment
.\runtime\node.exe src\app.js --stop

# Disable startup shortcut
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\manage-startup.ps1 -Action Disable

# Selectively restore only VLC settings still matching what VLC RPC wrote
.\runtime\node.exe scripts\setup-vlc-http.js --restore

# Or full rollback from timestamped backup
.\runtime\node.exe scripts\setup-vlc-http.js --rollback "<backup-path>"
```

## Privacy

Discord receives the activity title, state, playback times, artwork keys and configured hover text. These can reveal what you watch or listen to. Check Discord activity sharing before use. Offline artwork disables external metadata lookups by default. Enabling online artwork can send media metadata to providers and add external links to the activity.

The RPC reads VLC status over local HTTP and uses Discord Desktop IPC. The generated 24-byte password is stored as plaintext in the RPC configuration and VLC settings. A backup made after setup can contain the password. The restore manifest records the applied value and can also contain the previous password. Treat all of these files as private and avoid syncing or sharing them. The application does not pass the password on the VLC command line.

On Windows, new files inherit the parent directory's access rules. Node's file mode does not enforce a private Windows ACL. Use a user-only directory for portable mode and check **Properties → Security** before storing credentials in a custom location. Keep backups private after uninstall.

Media fields are cleaned before publication. Diagnostics use short messages and omit raw playback records. Treat custom metadata and configuration as sensitive. The config files are JavaScript and should come from a trusted source.

## Architecture

```
VLC HTTP (127.0.0.1:8080)
  → PlaybackController (single-flight poll, pause grace, seek/media sync)
  → metadata.js / format.js (filename cleanup, privacy sanitization)
  → ActivityPublisher (desired / in-flight / acknowledged state, bounded retry)
  → IpcTransport (custom framed IPC, nonce acks, exponential reconnect)
  → Discord Desktop (\\?\pipe\discord-ipc-N)
```

## Discord activity selection

An IPC acknowledgement confirms that Discord accepted an activity update or clear. Discord controls the activity shown on each surface according to its client behavior and sharing settings. Multiple RPC apps, including Arch Linux WSL Rich Presence, can publish independently. Stopping VLC clears its own activity and does not request a switch to WSL. The WSL application can continue running. See [Discord activity sharing](https://support.discord.com/hc/en-us/articles/7931156448919-Activity-Sharing-on-Discord-FAQ).

## Limitations

- Single-instance policy: one loopback HTTP endpoint monitors one VLC instance (`one-instance=1` is enabled by setup so File Explorer launches reuse the monitored instance).
- Reconnection can take several attempts. The publisher keeps the latest desired activity during the outage.
- Unsigned release artifacts may trigger Windows SmartScreen warnings.
- The startup shortcut was tested directly. Automatic launch at Windows sign-in remains unverified.
- External artwork fetching is opt-in and off by default.

## Troubleshooting

- **VLC status check**: `.\runtime\node.exe scripts\setup-vlc-http.js --status`
- **Port conflict check**: `.\runtime\node.exe scripts\setup-vlc-http.js --check-port`
- **Detect VLC path**: `.\runtime\node.exe scripts\setup-vlc-http.js --detect-vlc`
- **Duplicate instance**: If `src\app.js` prints `Another VLC RPC instance is already running`, a background process is already holding `.vlc-rpc.lock`.

- **No presence** — Check Discord Desktop, activity sharing and the VLC status flags. A password mismatch requires matching the RPC configuration to VLC or explicitly reapplying setup with VLC closed.
- **Port in use** — Close VLC and retry the port check. If still busy, choose an unused port in the RPC configuration and reapply. Setup refuses a busy port before changing VLC.
- **Startup conflict** — A shortcut owned by another deployment is protected. Disable it from that deployment before enabling startup here.
- **Missing artwork** — If you use a custom Discord application ID, upload the four named assets to that application and allow time for Discord to propagate them.

## Development

- Run all tests: `node --test` (requires Node.js 24.x for development; end users use the bundled runtime).
- Check syntax: `node --check <file>` and `bash -n start.sh`.
- Build with a Node 24 LTS Windows x64 distribution and free Inno Setup 6. Supply the unpacked runtime directory, including its license and npm. Use `-Iscc` for a custom compiler location, or `-NpmCmd` for a separate build-time npm. Build in a clean checkout.
  ```powershell
  .\scripts\build-release.ps1 -NodeRuntimeDir $runtimeDirectory -Iscc $compilerPath
  ```
  The output in `dist` includes the portable ZIP, installer and checksum list. Use `-SkipInstaller` for ZIP-only builds.

## License & Upstream Credits

Licensed under the [MIT License](./LICENSE).
Copyright (c) 2022 Green Discord, DylHack, PigPog.

Upstream projects and contributors

- [greendoescode/vlc-rpc](https://github.com/greendoescode/vlc-rpc)
- [PigPog's VLC Discord RPC](https://github.com/Pigpog/vlc-discord-rpc)

Bundled Windows releases include Node.js and production dependency licenses in `THIRD_PARTY_NOTICES.txt`. The installer uses Inno Setup by Jordan Russell and Martijn Laan.
