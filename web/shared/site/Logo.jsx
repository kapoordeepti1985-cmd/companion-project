import { useId } from 'react'

// The heart mark: two halves meeting in the middle — two people, together. Its colours follow the website's
// look (Admin → Websites); the Saathi pink and violet by default.
export function HeartMark({ size = 36, shine = true }) {
  const id = useId().replace(/:/g, '')
  const heart = 'M32 57C13 44 4 32.5 4 21.5 4 12.5 10.8 6 19.2 6 24.8 6 29.4 9 32 13.6 34.6 9 39.2 6 44.8 6 53.2 6 60 12.5 60 21.5 60 32.5 51 44 32 57Z'
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" style={{ flex: 'none' }}>
      <defs>
        <linearGradient id={`${id}p`} x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stopColor="color-mix(in srgb, var(--brand, #d63aa0) 80%, #fff)" /><stop offset="1" stopColor="var(--brand, #d63aa0)" /></linearGradient>
        <linearGradient id={`${id}v`} x1="1" y1="0" x2="0.4" y2="1"><stop offset="0" stopColor="color-mix(in srgb, var(--brand2, #7c4dff) 80%, #fff)" /><stop offset="1" stopColor="var(--brand2, #7c4dff)" /></linearGradient>
        <clipPath id={`${id}l`}><path d="M0 0H33V7C25 20 39 33 31 61L0 64Z" /></clipPath>
        <clipPath id={`${id}r`}><path d="M64 0H33V7C25 20 39 33 31 61L64 64Z" /></clipPath>
      </defs>
      <path d={heart} fill={`url(#${id}p)`} clipPath={`url(#${id}l)`} />
      <path d={heart} fill={`url(#${id}v)`} clipPath={`url(#${id}r)`} />
      <path d="M33 7C25 20 39 33 31 61" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      {shine && <path d="M14.5 17.5c1.6-3.2 4.4-4.9 7.6-5" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth="2.6" strokeLinecap="round" />}
    </svg>
  )
}

// Heart + brand name. The name comes from Admin → Website settings.
export function BrandLogo({ brand, size = 34 }) {
  return (
    <span className="brand-logo">
      <HeartMark size={size} />
      <span className="brand-logo-text">{brand}</span>
    </span>
  )
}
