// WebRTC video calls, signalled over the chat WebSocket. Free STUN by default;
// add a TURN server in the backend settings for people behind strict networks.
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { get, post } from './api.js'
import * as ws from './ws.js'

const CallCtx = createContext(null)
export const useCall = () => useContext(CallCtx)

export function CallProvider({ children }) {
  const [call, setCall] = useState(null) // {conversationId, name, state: ringing|calling|connecting|live|ended, incoming, offer}
  const pc = useRef(null)
  const local = useRef(null)
  const pendingIce = useRef([])
  const localVideo = useRef(null)
  const remoteVideo = useRef(null)
  const callRef = useRef(null)
  callRef.current = call

  const cleanup = () => {
    pc.current?.close(); pc.current = null
    local.current?.getTracks().forEach((t) => t.stop()); local.current = null
    pendingIce.current = []
  }
  const finish = (msg) => {
    cleanup()
    setCall((c) => (c ? { ...c, state: 'ended', message: msg } : null))
    setTimeout(() => setCall((c) => (c?.state === 'ended' ? null : c)), 2500)
  }

  const makePc = async (conversationId) => {
    const ice = await get('/config/ice')
    const p = new RTCPeerConnection({ iceServers: ice.iceServers })
    p.onicecandidate = (e) => { if (e.candidate) ws.send({ type: 'call.ice', conversation_id: conversationId, data: e.candidate.toJSON() }) }
    p.ontrack = (e) => { if (remoteVideo.current) remoteVideo.current.srcObject = e.streams[0] }
    p.onconnectionstatechange = () => {
      if (p.connectionState === 'connected') setCall((c) => c && { ...c, state: 'live' })
      if (p.connectionState === 'failed') { ws.send({ type: 'call.end', conversation_id: conversationId }); finish('The call could not connect. A TURN server may be needed on this network.') }
    }
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
    local.current = stream
    if (localVideo.current) localVideo.current.srcObject = stream
    stream.getTracks().forEach((t) => p.addTrack(t, stream))
    pc.current = p
    return p
  }

  const flushIce = async () => {
    for (const c of pendingIce.current) { try { await pc.current.addIceCandidate(c) } catch { /* ignore */ } }
    pendingIce.current = []
  }

  // Outgoing call. matchId lets the server check that both people allow calls.
  const start = async ({ conversationId, matchId, name }) => {
    if (callRef.current) return
    setCall({ conversationId, name, state: 'calling' })
    try {
      if (matchId) await post(`/matches/${matchId}/calls`)
      const p = await makePc(conversationId)
      const offer = await p.createOffer()
      await p.setLocalDescription(offer)
      ws.send({ type: 'call.offer', conversation_id: conversationId, data: { sdp: offer.sdp, type: offer.type } })
    } catch (e) {
      finish(e.name === 'NotAllowedError' ? 'Camera or microphone permission was not given.' : e.message)
    }
  }

  const accept = async () => {
    const c = callRef.current
    setCall({ ...c, state: 'connecting' })
    try {
      const p = await makePc(c.conversationId)
      await p.setRemoteDescription(c.offer)
      await flushIce()
      const answer = await p.createAnswer()
      await p.setLocalDescription(answer)
      ws.send({ type: 'call.answer', conversation_id: c.conversationId, data: { sdp: answer.sdp, type: answer.type } })
    } catch (e) {
      ws.send({ type: 'call.end', conversation_id: c.conversationId })
      finish(e.name === 'NotAllowedError' ? 'Camera or microphone permission was not given.' : e.message)
    }
  }
  const decline = () => { ws.send({ type: 'call.decline', conversation_id: callRef.current.conversationId }); finish('Declined') }
  const hangUp = () => { ws.send({ type: 'call.end', conversation_id: callRef.current.conversationId }); finish('Call ended') }

  useEffect(() => ws.subscribe(async (ev) => {
    const c = callRef.current
    if (ev.type === 'call.offer') {
      if (c) { ws.send({ type: 'call.decline', conversation_id: ev.conversation_id }); return }
      let name = 'Someone'
      try { name = (await get(`/conversations/${ev.conversation_id}`)).other_name || name } catch { /* ignore */ }
      setCall({ conversationId: ev.conversation_id, name, state: 'ringing', incoming: true, offer: ev.data })
      return
    }
    if (!c || ev.conversation_id !== c.conversationId) {
      if (ev.type === 'error' && c && ev.conversation_id === c.conversationId) finish(ev.detail)
      return
    }
    if (ev.type === 'call.answer' && pc.current) { await pc.current.setRemoteDescription(ev.data); await flushIce(); setCall((x) => x && { ...x, state: 'connecting' }) }
    else if (ev.type === 'call.ice') {
      if (pc.current?.remoteDescription) { try { await pc.current.addIceCandidate(ev.data) } catch { /* ignore */ } }
      else pendingIce.current.push(ev.data)
    } else if (ev.type === 'call.decline') finish(`${c.name} can't take the call now`)
    else if (ev.type === 'call.end') finish('Call ended')
    else if (ev.type === 'error') finish(ev.detail)
  }), [])

  const [muted, setMuted] = useState(false)
  const [camOff, setCamOff] = useState(false)
  const toggle = (kind) => {
    local.current?.getTracks().filter((t) => t.kind === kind).forEach((t) => { t.enabled = !t.enabled })
    if (kind === 'audio') setMuted((m) => !m); else setCamOff((m) => !m)
  }

  return (
    <CallCtx.Provider value={{ start, inCall: !!call }}>
      {children}
      {call && (
        <div className="call">
          <video className="remote" ref={remoteVideo} autoPlay playsInline />
          <video className="local" ref={localVideo} autoPlay playsInline muted />
          <div className="status">
            <h2>{call.name}</h2>
            <p>{{ ringing: 'Incoming video call', calling: 'Calling…', connecting: 'Connecting…', live: 'Live', ended: call.message }[call.state]}</p>
          </div>
          <div className="bar">
            {call.state === 'ringing' ? (
              <>
                <button onClick={accept}>Accept</button>
                <button className="danger" onClick={decline}>Decline</button>
              </>
            ) : call.state !== 'ended' && (
              <>
                <button className="ghost" style={{ color: '#fff' }} onClick={() => toggle('audio')}>{muted ? 'Unmute' : 'Mute'}</button>
                <button className="ghost" style={{ color: '#fff' }} onClick={() => toggle('video')}>{camOff ? 'Camera on' : 'Camera off'}</button>
                <button className="danger" onClick={hangUp}>End call</button>
              </>
            )}
          </div>
        </div>
      )}
    </CallCtx.Provider>
  )
}
