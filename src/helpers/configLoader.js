
const fs = require('fs');
const path = require('path');
const { generateHttpPassword } = require('./vlcConfig.js');

module.exports.getConfigPath = (configName) => path.join(__dirname, '..', '..', 'config', configName);

module.exports.getOrInit = (configName) => {
  const configPath = module.exports.getConfigPath(configName);
  fs.mkdirSync(path.dirname(configPath), { recursive: true });

  if (!fs.existsSync(configPath)) {
    let contents = fs.readFileSync(path.join(__dirname, 'configs', 'default_' + configName), 'utf8');
    if (configName === 'config.js') {
      const generated = generateHttpPassword();
      contents = contents.replace("password: ''", `password: '${generated}'`);
    }
    fs.writeFileSync(configPath, contents, { mode: 0o600 });
  }
  return require(configPath);
};
