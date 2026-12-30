const VLC = require("vlc.js");
const config = require("../helpers/configLoader.js").getOrInit("config.js");
const log = require("../helpers/lager.js");
const { PlaybackController } = require("../vlc/playbackController.js");
const { IpcTransport } = require("./ipcTransport.js");
const { ActivityPublisher } = require("./activityPublisher.js");

const transport = new IpcTransport({ clientId: config.rpc.id });
const publisher = new ActivityPublisher({ transport });
const vlcClient = new VLC.VLCClient(config.vlc);
const controller = new PlaybackController({
  poll: () => vlcClient.getStatus(),
  publish: (activity) => publisher.setDesired(activity),
  interval: config.rpc.updateInterval,
  pauseGraceMs: config.rpc.sleepTime,
});

transport.on("ready", () => log("Discord IPC ready"));
transport.on("disconnect", () => log("Discord IPC disconnected"));
transport.on("diagnostic", (message) => log(message));
publisher.on("diagnostic", (message) => log(message));

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  controller.stop();
  void publisher.shutdown();
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

log("Connecting to Discord IPC...");
publisher.start();
controller.start();
