// The Hindi texts and the way dates and prices are written come from the website's own files (web/shared), so a text that is
// corrected there is right in the app's next version too.
const { getDefaultConfig } = require('expo/metro-config')
const path = require('path')
const config = getDefaultConfig(__dirname)
const shared = path.resolve(__dirname, '../web/shared')
config.watchFolders = [shared, path.resolve(__dirname, '../web/companion/src')]
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')]
// the website's own word for web/shared; its settings (brand.js) come from the app's api.js
config.resolver.resolveRequest = (context, name, platform) => context.resolveRequest(context,
  name === '@shared/brand.js' ? path.resolve(__dirname, 'src/lib/brand.js') : name.startsWith('@shared/') ? path.join(shared, name.slice(8)) : name, platform)
module.exports = config
