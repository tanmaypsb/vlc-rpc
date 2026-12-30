const RPC = require("discord-rpc");
const VLC = require("vlc.js");
const config = require("../helpers/configLoader.js").getOrInit("config.js");
const format = require("./format.js");
const { PlaybackController } = require("../vlc/playbackController.js");

const client = new RPC.Client({ transport: "ipc" });
const vlcClient = new VLC.VLCClient(config.vlc);
const controller = new PlaybackController({
  poll: () => vlcClient.getStatus(),
  publish: (activity) => activity ? client.setActivity(activity) : client.clearActivity(),
  interval: config.rpc.updateInterval,
  pauseGraceMs: config.rpc.sleepTime,
});

client.on("ready", () => console.log("Logged in as", client.user.username));

function discordLogin() {
  console.log("Connecting to Discord...");
  client.login({ clientId: config.rpc.id })
    .then(() => controller.start())
    .catch((err) => {
      if (err.toString() === "Error: Could not connect") {
        console.log("Failed to connect to Discord. Is your Discord client open? Retrying in 20 seconds...");
        setTimeout(discordLogin, 20000);
      } else {
        console.log("An unknown error occurred when connecting to Discord");
        throw err;
      }
    });
}

discordLogin();
