/**
 * Starting point for
 * vlc-discord-rpc
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const configLoader = require('./helpers/configLoader.js');
const { acquireInstanceLock, requestStop } = require('./helpers/instanceLock.js');
const { isLoopbackHost } = require('./helpers/vlcConfig.js');
const log = require('./helpers/lager.js');
const appRoot = path.resolve(__dirname, '..');
const lockPath = path.join(configLoader.getConfigDir(), '.vlc-rpc.lock');
if (process.argv.includes('--stop')) {
	void requestStop(lockPath, appRoot).catch(() => {
		log('Cannot stop this RPC instance');
		process.exitCode = 1;
	});
	return;
}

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
let config;
try {
	config = configLoader.getOrInit('config.js');
} catch {
	log('Cannot load RPC configuration');
	process.exit(1);
}
if (!config?.vlc?.password || config.vlc.password === 'passwordgoeshere') {
	log('Set a private VLC HTTP password before starting');
	process.exit(1);
}
if (!isLoopbackHost(config.vlc.address)) {
	log('Refusing non-loopback VLC HTTP address');
	process.exit(1);
}

const lock = acquireInstanceLock({ lockPath, appRoot });
if (!lock.acquired) {
	log('Another VLC RPC instance is already running');
	process.exit(0);
}

const detached = config.rpc.detached !== false || process.argv.includes('detached');
const { createRpcRuntime } = require('./rpc/client.js');
const runtime = createRpcRuntime({
	config,
	logger: log,
	onShutdown: () => lock.release(),
});

let exiting = false;
const stopTimer = setInterval(() => {
	try {
		if (fs.readFileSync(lockPath + '.stop', 'utf8') === lock.startedAt) handleShutdown();
	} catch {}
}, 500);
stopTimer.unref();
function handleShutdown() {
	if (exiting) return;
	exiting = true;
	clearInterval(stopTimer);
	void runtime.shutdown().finally(() => {
		lock.release();
		process.exit(0);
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
	// Read the password from vlcrc instead of exposing it in process arguments.
	const child = spawn(command, ['--extraintf', 'http', '--http-host', config.vlc.address, '--http-port', config.vlc.port]);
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
