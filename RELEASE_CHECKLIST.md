# Release checklist

- [x] P8 accepted at `1e057c7`. P9 handover at `05daa52`.
- [x] Linux and native Windows regression suites, portable execution without system Node, paths containing spaces.
- [x] Per-user installation, upgrade and uninstall in isolation. Config preservation, backup, selective restoration, duplicate prevention and startup shortcut launch.
- [x] Production dependency audit and Node 24 LTS update. Verify runtime against the [Node checksums](https://nodejs.org/dist/v24.24.0/SHASUMS256.txt).
- [x] Live Discord IPC set, reconnect, republish and clear while WSL RPC runs.
- [x] Full Discord Desktop restart with an offline track change, publication of the current track and a clear on playback stop.
- [x] Review Windows credential inheritance and verify that a backup made after setup and the restore manifest can contain the VLC password.
- [x] User confirmed the visible VLC presence on the upgraded Windows deployment.
- [ ] Verify Windows sign-in and Discord activity prioritization separately.
- [x] Apply the approved VLC RPC 2.0.0 branding and verify the new application ID and four assets using native Discord IPC.
- [x] Verify final 2.0.0 artifact checksums, privacy and licenses. Confirm 32 production dependencies and all corresponding notices.
- [x] Run 54/54 tests on Linux and native Windows with the standalone runtime and system Node absent from Windows PATH.
- [x] Upgrade 1.3.1 to 2.0.0 in an isolated profile, verify the effective application ID and compare 561 installed files to staging. Verify uninstall and configuration preservation.
- [x] Verify the final portable build with native VLC and Discord Desktop. Playback, pause, resume and clear each received a matching acknowledgement.
- [x] Obtain explicit authorization to publish v2.0.0.
