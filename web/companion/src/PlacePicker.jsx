// Meeting place for a booking: search on Google Maps (when a key is set) and fill the full address.
// Without a key, people type the address; the boxes are the same either way.
import { useEffect, useRef, useState } from 'react'
import { brandSettings } from '@shared/brand.js'
import { loadGoogleMaps, mapsAuthFailed, mapsLink, placeToFields } from '@shared/maps.js'
import { PincodeInput } from '@shared/pincode.jsx'

const NOIDA = { lat: 28.5355, lng: 77.391 }

export const EMPTY_PLACE = { place_name: '', place_address: '', place_area: '', place_landmark: '', place_city: '', place_pincode: '', place_google_id: null, place_lat: null, place_lon: null }

export default function PlacePicker({ value, onChange }) {
  const key = brandSettings().maps_key
  const [status, setStatus] = useState(key ? 'loading' : 'off')  // loading | ready | off | failed
  const searchBox = useRef(null)
  const mapBox = useRef(null)
  const map = useRef(null)
  const marker = useRef(null)
  const set = (patch) => onChange((v) => ({ ...v, ...patch }))

  useEffect(() => {
    if (!key) return undefined
    let live = true
    const failed = () => live && setStatus('failed')
    window.addEventListener('gmaps-auth-failed', failed)
    ;(async () => {
      try {
        const g = await loadGoogleMaps(key)
        const { PlaceAutocompleteElement } = await g.importLibrary('places')
        const { Map } = await g.importLibrary('maps')
        if (!live || mapsAuthFailed()) return failed()
        const ac = new PlaceAutocompleteElement({ includedRegionCodes: ['in'] })
        ac.setAttribute('placeholder', 'Search café, mall, park or venue')
        searchBox.current.replaceChildren(ac)
        const start = value.place_lat != null ? { lat: value.place_lat, lng: value.place_lon } : NOIDA
        map.current = new Map(mapBox.current, { center: start, zoom: value.place_lat != null ? 16 : 11, streetViewControl: false, mapTypeControl: false, fullscreenControl: false, clickableIcons: false })
        marker.current = new g.Marker({ map: map.current, position: value.place_lat != null ? start : null, draggable: true })
        const moveTo = (lat, lng) => { marker.current.setPosition({ lat, lng }); set({ place_lat: Number(lat.toFixed(6)), place_lon: Number(lng.toFixed(6)) }) }
        marker.current.addListener('dragend', (e) => moveTo(e.latLng.lat(), e.latLng.lng()))
        map.current.addListener('click', (e) => moveTo(e.latLng.lat(), e.latLng.lng()))
        const pick = async (place) => {
          await place.fetchFields({ fields: ['id', 'displayName', 'formattedAddress', 'location', 'addressComponents'] })
          const f = placeToFields(place)
          set({ ...f, place_landmark: '' })
          if (place.location) { map.current.setCenter(place.location); map.current.setZoom(17); marker.current.setPosition(place.location) }
        }
        ac.addEventListener('gmp-select', ({ placePrediction }) => pick(placePrediction.toPlace()))
        ac.addEventListener('gmp-placeselect', ({ place }) => pick(place))   // older name of the same event
        setStatus('ready')
      } catch { failed() }
    })()
    return () => { live = false; window.removeEventListener('gmaps-auth-failed', failed) }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  const filled = value.place_name && value.place_address && value.place_city
  return (
    <fieldset className="place-picker">
      <legend>Where you'll meet <span className="muted small">(a public place)</span></legend>
      {key && status !== 'failed' && (<>
        <div ref={searchBox} className="place-search">{status === 'loading' && <span className="muted small">Loading Google Maps…</span>}</div>
        <div ref={mapBox} className="place-map" aria-label="Map: tap to move the pin" />
        <p className="muted small">Search the place, or tap the map to drop the pin exactly where you'll meet. Check the address below.</p>
      </>)}
      {status === 'failed' && <p className="small warn">Google Maps isn't available right now. Please type the address.</p>}
      <div className="place-grid">
        <label className="span2">Place name<input required minLength={3} maxLength={120} value={value.place_name} onChange={(e) => set({ place_name: e.target.value })} placeholder="e.g. Starbucks, Great India Place" /></label>
        <label className="span2">Full address<input required minLength={8} maxLength={250} value={value.place_address} onChange={(e) => set({ place_address: e.target.value })} placeholder="Shop / floor / building, street" /></label>
        <label>Area / locality<input required minLength={2} maxLength={80} value={value.place_area} onChange={(e) => set({ place_area: e.target.value })} placeholder="e.g. Sector 18" /></label>
        <label>Landmark <span className="muted small">(optional)</span><input maxLength={120} value={value.place_landmark} onChange={(e) => set({ place_landmark: e.target.value })} placeholder="e.g. near metro gate 2" /></label>
        <label>City<input required minLength={2} maxLength={60} value={value.place_city} onChange={(e) => set({ place_city: e.target.value })} placeholder="e.g. Noida" /></label>
        <PincodeInput required value={value.place_pincode} onChange={(pin) => set({ place_pincode: pin })}
          onFound={(p) => set({ place_state: p.state, place_district: p.district, ...(value.place_city ? {} : { place_city: p.district }) })} />
      </div>
      {filled && <a className="small" href={mapsLink(value)} target="_blank" rel="noopener noreferrer">Check this place on Google Maps ↗</a>}
    </fieldset>
  )
}
