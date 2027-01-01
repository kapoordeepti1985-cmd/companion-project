// The requests near this helper, asked again every 20 seconds while the app is open in front of them, and at once when
// the live connection or an alert says so. One copy for the whole
// app: the home page, the number on the tab and the full-screen request (ui/RequestAlert.jsx) all use it.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import { clearAlert, onAlert } from './alerts.js'
import { get, keep, kept, useUser } from './api.js'
import { connect, disconnect, onLive } from './live.js'

const EVERY = 20000
let board = {}
const listeners = new Set()
const set = (b) => { board = b; listeners.forEach((f) => f()) }
export async function loadBoard() {
  try { const data = await get('/tasks/jobs/open'); keep('board', data); set({ data }) } catch (e) {
    const data = board.data || (e.offline ? await kept('board') : null)   // no signal: what was there last, and the page says so
    set({ data: board.data || data, error: e.message })
  }
}
export const useBoard = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f) }, () => board, () => board)
export const waitingIn = (b) => (b.data?.jobs || []).filter((t) => (t.for_me || t.asked_me) && t.respond_by && new Date(t.respond_by) > Date.now())

// In the root of the app, once.
export function useKeepBoard() {
  const user = useUser()
  const helper = user?.role === 'companion'
  const [front, setFront] = useState(AppState.currentState !== 'background')
  const on = useCallback((state) => setFront(state === 'active'), [])
  useEffect(() => { const x = AppState.addEventListener('change', on); return () => x.remove() }, [on])
  useEffect(() => { set({}) }, [user?.user_id])
  useEffect(() => {
    if (!user || !front) return undefined
    connect()
    if (!helper) return disconnect   // a customer's bookings and chats listen by themselves
    loadBoard()
    const t = setInterval(loadBoard, EVERY)
    const off = [onAlert(loadBoard), onLive((ev) => {
      if (ev.type === 'job.gone') clearAlert(ev.task_id)
      if (ev.type === 'job.gone' || ev.type === 'notify') loadBoard()
    })]
    return () => { clearInterval(t); off.forEach((f) => f()); disconnect() }
  }, [helper, front, user?.user_id])
}
