// The Hindi texts and the way dates and prices are written come from the website's own files (web/shared), so a text that is
// corrected there is right in the app's next version too.
const { getDefaultConfig } = require('expo/metro-config')
const path = require('path')
const config = getDefaultConfig(__dirname)
config.watchFolders = [path.resolve(__dirname, '../web/shared')]
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')]
module.exports = config
