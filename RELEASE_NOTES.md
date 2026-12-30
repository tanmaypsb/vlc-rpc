# VLC-RPC 1.3.1 · Windows x64 release candidate

Unsigned local build with Node.js 24.24.0 LTS and 32 production dependencies. The portable ZIP and per-user installer include the upstream MIT license and third-party notices. Verify downloads using `SHA256SUMS.txt`.

## Changes

- Launch silently without a system Node.js installation. Portable configuration stays beside the app. Installed configuration lives under `%APPDATA%\vlc-rpc`.
- Opt into VLC setup and startup independently. Setup checks the loopback port, backs up existing VLC settings and preserves the original restore history across repeated setup. Uninstall preserves later edits and removes only the startup shortcut owned by this installation.
- Clean media fields, hide raw Discord errors in diagnostics and keep the VLC password out of process arguments.
- Retain the latest activity during IPC interruptions and republish after Discord signals readiness. Stopping playback clears VLC's activity.

## Verification

The 52-test suite passed on Linux and native Windows. Isolated installation, upgrade and uninstall exercised a path containing spaces, a running instance, startup shortcut execution and selective VLC restoration. A real Discord Desktop test with synthetic VLC audio received two set and two clear acknowledgements, including republication after a forced IPC disconnect. Both the WSL and existing VLC RPC processes ran during playback.

The IPC test did not establish which activity Discord displayed. A full Discord restart and a Windows sign-in remain unverified. See the [README](README.md) for privacy and troubleshooting details.

## Before publication

Confirm the fork name, repository references, screenshots, publisher metadata and Discord application ownership. The candidate retains the inherited application ID and artwork keys. The installer and ZIP are unsigned.
