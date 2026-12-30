const VLC = require("vlc.js");
const configLoader = require("../helpers/configLoader.js");
const log = require("../helpers/lager.js");
const { isLoopbackHost } = require("../helpers/vlcConfig.js");
const { PlaybackController } = require("../vlc/playbackController.js");
const { IpcTransport } = require("./ipcTransport.js");
const { ActivityPublisher } = require("./activityPublisher.js");

function createRpcRuntime({ config, logger = log, onShutdown } = {}) {
  if (!isLoopbackHost(config.vlc.address)) {
    throw new RangeError("VLC HTTP address must be a loopback host (127.0.0.1, localhost, or ::1)");
  }
  const transport = new IpcTransport({ clientId: config.rpc.id });
  const publisher = new ActivityPublisher({ transport });
  const address = config.vlc.address.trim().toLowerCase();
  const vlcClient = new VLC.VLCClient({ ...config.vlc, address: address === "::1" ? "[::1]" : address });
  let lastVlcAvailable = null;

  const poll = async () => {
    try {
      const status = await vlcClient.getStatus();
      if (lastVlcAvailable !== true) {
        lastVlcAvailable = true;
        logger("VLC HTTP endpoint available");
      }
      return status;
    } catch {
      if (lastVlcAvailable !== false) {
        lastVlcAvailable = false;
        logger("VLC HTTP endpoint unavailable");
      }
      return null;
    }
  };

  const controller = new PlaybackController({
    poll,
    publish: (activity) => publisher.setDesired(activity),
    interval: config.rpc.updateInterval,
    pauseGraceMs: config.rpc.sleepTime,
  });

  transport.on("ready", () => logger("Discord IPC ready"));
  transport.on("disconnect", () => logger("Discord IPC disconnected"));
  transport.on("diagnostic", (message) => logger(message));
  publisher.on("diagnostic", (message) => logger(message));
  publisher.on("published", (kind) => {
    logger(kind === "clear" ? "Discord activity cleared" : "Discord activity updated");
  });

  let shuttingDown = false;
  function shutdown() {
    if (shuttingDown) return Promise.resolve();
    shuttingDown = true;
    controller.stop();
    return publisher.shutdown().finally(() => {
      if (typeof onShutdown === "function") onShutdown();
    });
  }

  return {
    transport,
    publisher,
    controller,
    start() {
      logger("Connecting to Discord IPC...");
      publisher.start();
      controller.start();
    },
    shutdown,
  };
}

if (require.main === module) {
  const config = configLoader.getOrInit("config.js");
  const runtime = createRpcRuntime({ config });
  process.once("SIGINT", () => { void runtime.shutdown(); });
  process.once("SIGTERM", () => { void runtime.shutdown(); });
  runtime.start();
}

module.exports = { createRpcRuntime };
