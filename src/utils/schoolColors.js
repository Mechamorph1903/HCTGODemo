import { normalise } from './placeSearch'

//turns the schools staff set up on the dashboard into what Explore draws. staff pick two colours,
//primary for the circle and secondary for the icon in it, and the words' colour is worked out here.
//the dashboard's school editor previews with the same steps, in its utils/schoolColors.js

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const toHex = (rgb) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('').toUpperCase()}`
const isHex = (text) => /^#[0-9a-f]{6}$/i.test(text ?? '')

//how bright a colour looks, from 0 to 1, and the contrast between two of them (wcag)
const luminance = (hex) => {
  const [r, g, b] = channels(hex).map((c) => c / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (high + 0.05) / (low + 0.05)
}

//the colour as words on a background: itself where it can be read, otherwise darker on white or
//lighter on black, a step at a time until it can. gold on white and maroon on black both vanish
export const readableShade = (color, background) => {
  const towards = luminance(background) > 0.5 ? 0 : 255
  for (let step = 0; step < 20; step++) {
    const shade = toHex(channels(color).map((c) => c + (towards - c) * step * 0.05))
    if (contrast(shade, background) >= 4.5) return shade
  }
  return towards ? '#FFFFFF' : '#000000'
}

//gives back a function from a place's name to its school, or null. a place belongs to a school when
//its name ends in the school's letters, like (USM), or has the school's name or another name for it
//in it. the letters are checked first, since staff put those there on purpose. on their own letters
//count only if staff listed them as another name: HHS can be a health department
export const schoolFinder = (schools) => {
  const ready = schools
    .filter((s) => s?.key && s.name && isHex(s.primary) && isHex(s.secondary))
    .map((s) => ({
      suffix: `(${s.key})`.toLowerCase(),
      names: [s.name, ...(Array.isArray(s.aliases) ? s.aliases : [])].map(normalise).filter(Boolean).map((n) => ` ${n} `),
      look: { logo: s.logo || null, circle: s.primary, icon: s.secondary, textLight: readableShade(s.primary, '#FFFFFF'), textDark: readableShade(s.primary, '#000000') },
    }))

  return (placeName) => {
    const lower = String(placeName ?? '').toLowerCase()
    const bySuffix = ready.find((s) => lower.includes(s.suffix))
    if (bySuffix) return bySuffix.look
    const words = ` ${normalise(placeName)} `
    return ready.find((s) => s.names.some((n) => words.includes(n)))?.look ?? null
  }
}
