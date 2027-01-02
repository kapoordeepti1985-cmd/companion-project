// What is still open in a helper's registration. Only the server knows the rule: registration_missing in GET /helpers/me (and in
// GET /tasks/jobs/open). A server that doesn't send it yet asks for nothing more after the services.
import { router } from 'expo-router'
import { get } from './api.js'

export const STEPS = [
  ['services', 'tag-outline', 'Your services and areas', '/services'],
  ['papers', 'card-account-details-outline', 'ID and PAN', '/papers'],
  ['selfie', 'face-recognition', 'Selfie check', '/selfie'],
]
export const nextStep = (missing) => STEPS.find(([k]) => missing?.includes(k))

// After a step is saved: the next open one, or the thank you page. What is behind is the home page, so "back" stops here.
export async function goOn(me) {
  const missing = (me || await get('/helpers/me')).registration_missing, next = nextStep(missing)
  router.replace(next ? next[3] : missing?.length ? '/' : '/thanks')   // a step this version doesn't know: the home page says so
}
