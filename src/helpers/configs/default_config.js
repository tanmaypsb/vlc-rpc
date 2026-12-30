module.exports = {

  // Version of the config file
  configFileVersion: "1.2",

  // The full path to your VLC executable
  // If left blank, typical defaults are used
  vlcPath: "",

  debug : "false",


  console: {
    // Sets the "Presence Updated" text to off or on
    presencestate : false,
    
    // Sets the console to Task icon mode (wip)
    taskicon : false,

    // Sets it to show whats now playing
    nowplaying : true

  },

  rpc: {

    // Disable external artwork and metadata provider requests by default
    offlineArtwork: true,
    
    // Set the hover text for the images, accepts "title", "artist", "album", "volume" and "fetched".
    // Empty by default so offline mode does not display "Artwork fetched from Nowhere".
    largeImageText: "",
    smallImageText: "volume",

    // The Discord application ID for the rich presence
    id: '1032293686098272316',

    // How frequently in milliseconds to check for updates
    updateInterval: 1000,

    // Preferred provider of the album artwork. Supported values
    //   "staticoverrides" (for values from `config/staticoverrides.js`)
    //   "musichoarders" (for closest fit from servicese below)
    //   "apple", "bandcamp", "deezer", "qobuz", "spotify", "soundcloud", "tidal" and "coverartarchive"
    whereToFetchOnline: "staticoverrides",

    // This feature enables showing the Samplerate and Bitdepth by the title of a song. 
    // EG: Lorem [32bit/41kHz]
    enableSampleRate: false,

    // Preferred provider of the rpc button (as above)
    changeButtonProvider: "staticoverrides",

    // Whether to use persistent cache for MusicHoarders queries
    persistentMusicHoardersCache: false,

    // When playback is paused, wait this many milliseconds 
    // before removing your rich presence
    sleepTime: 30000,

    // Show the album track number when applicable. Example: (2 of 10)
    displayTrackNumber: true,

    // Show the remaining playback time
    displayTimeRemaining: true,

    // Keep rich presence when playback is stopped (disabled: PlaybackController clears on stop).
    showStopped: false,

    // Detached mode is the default: open VLC normally after one-time HTTP configuration.
    // Set to false only if you want vlc-rpc to spawn VLC itself.
    detached: true,

    // Changes the big icon of the rich presence
    // Some of the available icons are: vlc, vlcflat, vlcblue, vlcneon, vlcxmas
    largeIcon: "vlc",

  },

  vlc: {

    // Auto-generated securely on first run when config/config.js is created.
    // Must match http-password in VLC's vlcrc (loopback only).
    password: '',

    // This must correspond with the port VLC's web interface uses
    port: 8080,

    // Loopback address of VLC's web interface (127.0.0.1, localhost, or ::1).
    address: '127.0.0.1'

  },
};
