// Loads the Google Maps JavaScript API once (Places API (New) + markers).
// The key is a browser key from Admin's .env (GOOGLE_MAPS_API_KEY); lock it to your website's addresses in Google Cloud.
let loading = null
let authFailed = false

export const mapsAuthFailed = () => authFailed

export function loadGoogleMaps(key) {
  if (!key) return Promise.reject(new Error('No Google Maps key'))
  if (window.google?.maps?.importLibrary) return Promise.resolve(window.google.maps)
  if (loading) return loading
  loading = new Promise((resolve, reject) => {
    window.__gmapsReady = () => resolve(window.google.maps)
    window.gm_authFailure = () => { authFailed = true; window.dispatchEvent(new Event('gmaps-auth-failed')) }  // bad or locked key
    const s = document.createElement('script')
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&libraries=places&region=IN&language=en&callback=__gmapsReady`
    s.async = true
    s.onerror = () => { loading = null; reject(new Error('Google Maps could not load')) }
    document.head.appendChild(s)
  })
  return loading
}

// A Google Maps link anyone can open (no key, no cost).
export function mapsLink({ place_name, place_address, place_area, place_city, place_pincode, place_lat, place_lon, place_google_id }) {
  const q = place_lat != null && place_lon != null
    ? `${place_lat},${place_lon}`
    : [place_name, place_address, place_area, place_city, place_pincode].filter(Boolean).join(', ')
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}${place_google_id ? `&query_place_id=${encodeURIComponent(place_google_id)}` : ''}`
}

// Turns a Places API (New) place into our address fields.
export function placeToFields(place) {
  const comps = place.addressComponents || []
  const get = (...types) => comps.find((c) => types.some((t) => c.types.includes(t)))?.longText || ''
  const area = get('sublocality_level_1', 'sublocality', 'neighborhood', 'sublocality_level_2')
  const city = get('locality', 'administrative_area_level_3', 'administrative_area_level_2')
  let address = place.formattedAddress || ''
  // keep the street part; area, city, state and pincode have their own boxes
  const cut = [area, city].filter(Boolean).map((x) => address.indexOf(`, ${x}`)).filter((i) => i > 0)
  if (cut.length && Math.min(...cut) >= 8) address = address.slice(0, Math.min(...cut))
  return {
    place_name: place.displayName || '',
    place_address: address,
    place_area: area,
    place_city: city,
    place_pincode: get('postal_code'),
    place_google_id: place.id || null,
    place_lat: place.location ? Number(place.location.lat().toFixed(6)) : null,
    place_lon: place.location ? Number(place.location.lng().toFixed(6)) : null,
  }
}
