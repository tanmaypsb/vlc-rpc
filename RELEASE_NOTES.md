# Release Notes — v1.3.1 (P9 Release Candidate, Unsigned)

> **Status**: Local release preparation candidate. Binaries are **unsigned** and have not been published to GitHub.

## Highlights

- **Dependency-free Discord IPC**: Replaced `discord-rpc` and `register-scheme` with a custom framed Node.js IPC transport supporting fragmentation, coalescing, UTF-8 safety, nonce-correlated acknowledgements, ping/pong, generation isolation, and bounded exponential reconnect backoff (`1s`–`30s`).
- **Acknowledged Activity Publisher**: Tracks `desired`, `inFlight`, and `acknowledged` activity separately, prevents stale acknowledgements and duplicate-state backoff bypasses, retains latest state while disconnected, republishes on reconnect, and clears presence explicitly (`null` → verified `null` response from Discord Desktop).
- **Normal File Explorer VLC Launches**: Detached background mode is now default, with one-time consent-based loopback HTTP configuration (`127.0.0.1:8080`), unique auto-generated private credentials, timestamped `vlcrc` backups, selective restore on uninstall, port-conflict detection, and single-instance locking.
- **Clean Video Titles & Privacy**: Video presence prefers cleaned local filenames over promotional embedded titles, strips paths/URL queries/release tags while preserving movie names and years (e.g., `The Witch (2015)`), parses common TV episode patterns, keeps offline artwork enabled by default, and eliminates repetitive formatter logs.
- **Windows Packaging**: Added standalone portable ZIP build script (`scripts/build-release.ps1`) bundling Node.js v24.15.0 x64 and production dependencies, plus Inno Setup 6 installer script (`packaging/vlc-rpc.iss`) and `THIRD_PARTY_NOTICES.txt`.

## Verification Summary

- Linux Node.js v24.15.0 and native Windows Node.js v24.15.0 regression suites pass.
- Live native Windows E2E verified normal `vlc.exe` launches (zero HTTP flags) and 8/8 real Discord Desktop IPC acknowledgements including explicit `null` clear responses.
- User visually confirmed Discord Rich Presence displays `The Witch (2015)` with VLC artwork, video category, elapsed/duration timestamps, and playback progress.

## Remaining Items Before Public Release

- Approve final fork branding (project name, package metadata, repository URLs, and optional new Discord Developer Portal application ID).
- Optionally install Inno Setup 6 (`ISCC.exe`) to compile the `.exe` installer alongside the portable ZIP.
- Code signing is intentionally not configured (no paid certificate); clearly document unsigned status for users.
