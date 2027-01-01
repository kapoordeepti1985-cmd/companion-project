// Stands in for web/shared/brand.js when a text file of the website is used here (metro.config.cjs).
import { payOnline, siteSettings } from './api.js'
export const brandSettings = () => siteSettings()
export { payOnline }
