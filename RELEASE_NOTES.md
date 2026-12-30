# VLC RPC v2.0.0

VLC RPC by **XAIDEN** shows VLC playback in Discord Desktop. Open media in VLC as usual and the background app publishes the title, artwork and playback progress. It clears the activity when playback stops. This is an unofficial integration independent of VideoLAN and Discord.

## What's new

- **Independent Discord application.** VLC Media Player uses application ID `1587782780748832932`. Upgrades map the previous default in memory and preserve custom IDs and the original configuration file.
- **Cleaner activity.** Video titles favor cleaned filenames. Network playback uses VLC artwork, including YouTube. External metadata and artwork lookups are off by default.
- **Recovery and privacy.** The local IPC client tracks acknowledgements, retries interrupted connections and republishes the current activity after Discord reconnects. Diagnostics omit raw playback data.
- **Standalone Windows packages.** Both include Node.js 24.24.0 x64, 32 production dependencies and third-party notices. The per-user installer offers optional startup and VLC setup. Portable mode stores its configuration alongside the app.

## Install on Windows 11 x64

**The installer and ZIP are unsigned.** Windows SmartScreen may warn about an unknown publisher. Compare the SHA-256 hash of the downloaded file with `SHA256SUMS.txt` before running it. Close VLC before changing its settings.

- **Installer** — Run `vlc-rpc-2.0.0-win-x64-setup.exe` as your normal user. Select VLC setup to enable loopback HTTP and single-instance mode. Startup at sign-in is optional. Launch VLC RPC from the Start menu.
- **Portable** — Extract `vlc-rpc-2.0.0-win-x64-portable.zip` into a private folder. In PowerShell, run `.\runtime\node.exe scripts\setup-vlc-http.js --dry-run` to preview the settings. To apply them, run the same command with `--apply`. Double-click `scripts\start-hidden.vbs` to launch.
- **Upgrades** — Stop the old copy first. Keep the existing configuration and use only one deployment per VLC profile. See the [installation and rollback guide](https://github.com/tanmaypsb/vlc-rpc/blob/v2.0.0/README.md#installation-windows).

## Verification

- **54/54 tests passed** on Linux and native Windows. The Windows suite used the bundled runtime with system Node.js absent from PATH.
- Discord Desktop acknowledged the new application ID and resolved all four artwork keys. Native VLC playback, pause, resume and stop received four matching acknowledgements. The user confirmed the visible activity on the upgraded deployment.
- An isolated upgrade from 1.3.1 preserved the configuration. All 561 staged files matched the installed copy. Uninstall removed the test installation and retained user settings.
- Earlier P9 testing included a full Discord Desktop restart with an offline track change. The publisher sent the current track after reconnecting and cleared it on stop. Both the existing VLC RPC and Arch Linux WSL Rich Presence processes stayed running.

## Known limitations

Discord controls visible activity selection. An IPC acknowledgement confirms acceptance. Clearing VLC's activity does not guarantee that another app becomes visible. Reconnection can take several attempts.

The VLC HTTP password is stored in plaintext in the RPC configuration and VLC settings. Backups and the restore manifest can also contain credentials. Keep these files private. The startup shortcut was tested directly. Automatic launch at Windows sign-in remains unverified.

## Credits

MIT License. Copyright (c) 2022 Green Discord, DylHack, PigPog. This work builds on [greendoescode/vlc-rpc](https://github.com/greendoescode/vlc-rpc) and [PigPog's VLC Discord RPC](https://github.com/Pigpog/vlc-discord-rpc). See the [license](https://github.com/tanmaypsb/vlc-rpc/blob/v2.0.0/LICENSE) and the bundled `THIRD_PARTY_NOTICES.txt`.
