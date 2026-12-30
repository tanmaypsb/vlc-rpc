# VLC RPC 2.0.0 · Windows x64

[VLC RPC](https://github.com/tanmaypsb/vlc-rpc) by XAIDEN is an unofficial integration independent of VideoLAN and Discord.

Unsigned local build with Node.js 24.24.0 LTS and 32 production dependencies. The portable ZIP and per-user installer include the upstream MIT license and third-party notices. Verify downloads using `SHA256SUMS.txt`.

## Changes

- Use the independent **VLC Media Player** Discord application, ID `1587782780748832932`. The loader maps the old default at runtime, preserving custom IDs and the original config file.
- Use `vlc` artwork for YouTube and other network playback. Playback icons are limited to `playing`, `paused` and `stopped`. Unknown states omit the small image.
- Launch silently without a system Node.js installation. Portable configuration stays beside the app. Installed configuration lives under `%APPDATA%\vlc-rpc`.
- Opt into VLC setup and startup independently. Setup checks the loopback port, backs up existing VLC settings and preserves the original restore history across repeated setup. Uninstall preserves later edits and removes only the startup shortcut owned by this installation.
- Clean media fields, hide raw Discord errors in diagnostics and keep the VLC password out of process arguments.
- Retain the latest activity during IPC interruptions and republish after Discord signals readiness. Stopping playback clears VLC's activity.

## Verification

The 54-test suite covers Linux and native Windows, including migration and artwork selection. Discord Desktop acknowledged four activity updates for the new application ID, resolved all four asset keys to distinct IDs and returned null for the clear. The YouTube metadata fixture resolved to the same VLC artwork as local playback.

Earlier P9 testing covered the background and packaging lifecycle. Isolated installation, upgrade and uninstall exercised a path containing spaces, a running instance, startup shortcut execution and selective VLC restoration. A real Discord Desktop test with synthetic VLC audio received two set and two clear acknowledgements, including republication after a forced IPC disconnect. Both the WSL and existing VLC RPC processes ran during playback.

### Full Discord Desktop restart

The earlier P9 candidate played two synthetic tracks in an isolated VLC profile. All Discord processes and IPC pipes were absent during the track change. After relaunch, the first connection attempt timed out and the next reached READY. Discord acknowledged the current track about 98 seconds after disconnect. Its title, activity type and playback timestamps matched VLC. Stopping playback returned a null acknowledgement while the VLC HTTP endpoint was still available. The three acknowledgements covered the initial track, current track and clear.

Both existing RPC processes retained their process IDs and start times. The supervised WSL helper continued its 15-second heartbeat pattern after recovery. The existing VLC deployment authenticated 15 polls against a temporary loopback fixture and showed write and read activity at both playback transitions. These observations confirm process continuity and activity, with direct IPC acknowledgement evidence from the portable candidate.

### Visibility and credential protection

Discord accepted the IPC updates. The desktop accessibility check did not establish which activity appeared during playback or after stop. A Windows sign-in also remains unverified. The [README](README.md) explains activity selection.

The inspected Windows files inherited permissions for the current user, SYSTEM and Administrators. A controlled reapplication confirmed that the backup and restore manifest can contain plaintext credentials. The configured directory's access rules determine who can read them.

## License

MIT. Copyright (c) 2022 Green Discord, DylHack, PigPog. See [LICENSE](LICENSE) and the third-party notices in the Windows packages.
