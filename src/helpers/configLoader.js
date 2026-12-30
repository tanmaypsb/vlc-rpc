
const fs = require('fs');
const os = require('os');
const path = require('path');
const { generateHttpPassword } = require('./vlcConfig.js');

function getConfigDir() {
  if (process.env.VLC_RPC_CONFIG_DIR) {
    return process.env.VLC_RPC_CONFIG_DIR;
  }
  const appRoot = path.join(__dirname, '..', '..');
  const localDir = path.join(appRoot, 'config');
  // Preserve existing local config deployments and explicit portable builds.
  if (fs.existsSync(path.join(localDir, 'config.js')) || fs.existsSync(path.join(appRoot, 'portable.flag'))) {
    return localDir;
  }
  if (process.platform === 'win32' && process.env.APPDATA) {
    return path.join(process.env.APPDATA, 'vlc-rpc');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'vlc-rpc');
  }
  return localDir;
}

module.exports.getConfigDir = getConfigDir;
module.exports.getConfigPath = (configName) => path.join(module.exports.getConfigDir(), configName);

module.exports.getOrInit = (configName) => {
  const configPath = module.exports.getConfigPath(configName);
  fs.mkdirSync(path.dirname(configPath), { recursive: true });

  if (!fs.existsSync(configPath)) {
    let contents = fs.readFileSync(path.join(__dirname, 'configs', 'default_' + configName), 'utf8');
    if (configName === 'config.js') {
      const generated = generateHttpPassword();
      contents = contents.replace("password: ''", `password: '${generated}'`);
    }
    try {
      fs.writeFileSync(configPath, contents, { mode: 0o600, flag: 'wx' });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  const config = require(configPath);
  // Migrate only the inherited ID. User configs are executable JavaScript and
  // may contain comments, computed values or credentials that must stay intact.
  if (configName === 'config.js' && config?.rpc?.id === '1032293686098272316') {
    const { id } = require('./configs/default_config.js').rpc;
    return { ...config, rpc: { ...config.rpc, id } };
  }
  return config;
};
