/**
 * Starting point for
 * vlc-discord-rpc
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const configLoader = require('./helpers/configLoader.js');
const { acquireInstanceLock } = require('./helpers/instanceLock.js');
const { generateHttpPassword, isLoopbackHost } = require('./helpers/vlcConfig.js');
const log = require('./helpers/lager.js');
const { createRpcRuntime } = require('./rpc/client.js');

const platformDefaults = {
	win32: 'C:/Program Files/VideoLAN/VLC/vlc.exe',
	// Alternative path to Windows VLC executable
	winalt: 'C:/Program Files (x86)/VideoLAN/VLC/vlc.exe',
	linux: '/usr/bin/vlc',
	// Alternative path if you were using flatpak instead of apt/dnf/pacman/etc...
	flatpak: '/var/lib/flatpak/app/org.videolan.VLC/x86_64/stable/active/export/bin/org.videolan.VLC',
	unix: '/usr/bin/vlc',
	// Mac OS
	darwin: '/Applications/VLC.app/Contents/MacOS/VLC',
};

// Initialize config and password BEFORE creating the VLC client or starting RPC.
const config = configLoader.getOrInit('config.js');
if (!config.vlc.password || config.vlc.password === 'passwordgoeshere') {
	config.vlc.password = generateHttpPassword();
}
if (!isLoopbackHost(config.vlc.address)) {
	log('Refusing non-loopback VLC HTTP address');
	process.exit(1);
}

const lockPath = path.join(configLoader.getConfigDir(), '.vlc-rpc.lock');
const lock = acquireInstanceLock({ lockPath });
if (!lock.acquired) {
	log('Another vlc-rpc instance is already running');
	process.exit(0);
}

const detached = config.rpc.detached !== false || process.argv.includes('detached');
const runtime = createRpcRuntime({
	config,
	logger: log,
	onShutdown: () => lock.release(),
});

let exiting = false;
function handleShutdown() {
	if (exiting) return;
	exiting = true;
	void runtime.shutdown().finally(() => {
		lock.release();
	});
}

process.once('SIGINT', handleShutdown);
process.once('SIGTERM', handleShutdown);
process.once('exit', () => lock.release());

log('Application started');
runtime.start();

if (!detached) {
	if (process.platform === "win32") {
		if (!fs.existsSync(platformDefaults.win32)) {
			// Use alternative Windows path
			platformDefaults.win32 = platformDefaults.winalt;
		}
	}
	if (process.platform === "linux") {
		if (fs.existsSync(platformDefaults.flatpak)) {
			// If linux path doesn't exist (which is likely if you don't use apt/dnf/pacman).
			platformDefaults.linux = platformDefaults.flatpak;
		} else {
			const flatpakUserPath = `${os.homedir()}/.local/share/flatpak/app/org.videolan.VLC/x86_64/stable/active/export/bin/org.videolan.VLC`;
			if (fs.existsSync(flatpakUserPath)) {
				platformDefaults.linux = flatpakUserPath;
			}
		}
	}

	const command = config.vlcPath || platformDefaults[process.platform] || 'vlc';
	const child = spawn(command, ['--extraintf', 'http', '--http-host', config.vlc.address, '--http-password', config.vlc.password, '--http-port', config.vlc.port]);
	child.on('exit', () => {
		log('VLC closed; exiting');
		void runtime.shutdown().finally(() => {
			lock.release();
			process.exit(0);
		});
	});
	child.on('error', () => {
		log('Failed to launch VLC; verify vlcPath in config/config.js');
		void runtime.shutdown().finally(() => {
			lock.release();
			setTimeout(() => process.exit(1), 20000);
		});
	});
}
