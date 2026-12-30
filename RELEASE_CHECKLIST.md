# Release Checklist

- [x] P0–P8 accepted (Linux & Windows unit/integration suites green; live Discord IPC and visible UI confirmed).
- [x] Removed `discord-rpc` and `register-scheme` dependencies; `npm audit` clean.
- [x] Detached loopback-only background architecture with single-instance lock.
- [x] Video filename cleanup, TV episode parsing, and privacy sanitization verified.
- [x] Portable ZIP builder (`scripts/build-release.ps1`) with bundled Node.js x64 runtime, production deps, and `THIRD_PARTY_NOTICES.txt`.
- [x] Inno Setup 6 per-user installer script (`packaging/vlc-rpc.iss`) prepared.
- [x] Selective `vlcrc` restore on uninstall (preserves subsequent user edits) and port-conflict detection.
- [x] README, release notes, and upstream MIT attribution updated.
- [x] SHA-256 checksums generated in `dist/SHA256SUMS.txt`.
- [ ] P9C branding approval (name, repo URLs, Discord App ID, assets) — awaiting user decision.
- [ ] Optional: compile `dist/vlc-rpc-1.3.1-win-x64-setup.exe` with Inno Setup 6 (`ISCC.exe`) if desired.
- [ ] Push tags/commits and publish GitHub release (explicitly deferred until approved).
