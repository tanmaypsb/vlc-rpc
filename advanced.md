# Advanced configuration

Detached mode is the default. It polls VLC while the RPC runs independently. See [installation and rollback](README.md) for the setup commands and config locations.

To launch VLC from the RPC, set `rpc.detached` to `false` and optionally set `vlcPath` to the executable. Configure VLC HTTP first so VLC reads its password from `vlcrc`. Closing the launched VLC process exits the RPC.

Use a loopback address and the same port and password in both configurations. Keep the default offline artwork setting for local-only metadata processing. Discord still receives the activity you publish.
