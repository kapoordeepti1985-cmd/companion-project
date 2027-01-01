// The same check as the website (web/shared/birth.jsx) and the server: what is wrong with a date of birth, or null.
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export function birthWrong({ d, m, y }, today = new Date()) {
  if (!d) return 'Choose the day you were born.'
  if (!m) return 'Choose the month you were born.'
  if (!/^\d{4}$/.test(y)) return 'Type the year you were born, with 4 digits, like 1995.'
  if (+d > new Date(Date.UTC(2000, +m, 0)).getUTCDate() || (+m === 2 && +d === 29 && new Date(Date.UTC(+y, 1, 29)).getUTCMonth() !== 1)) return "This month doesn't have that day. Check the day and the month."
  const age = today.getFullYear() - y - (today.getMonth() + 1 < +m || (today.getMonth() + 1 === +m && today.getDate() < +d) ? 1 : 0)
  if (age < 0 || age > 100) return 'Check the year you were born.'
  return age < 18 ? 'You must be 18 or older to join' : null
}
