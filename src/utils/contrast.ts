//picks black or white text for whatever colour it sits on, whichever is easier to read.
//
//this is not the "invert every channel" trick (255 - r, 255 - g, 255 - b). inverting works for
//dark and light colours but fails exactly where it matters: a mid grey like #808080 inverts to
//#7f7f7f, which is the same grey, so the text vanishes. and it gives coloured text (a purple
//background gets a yellow-green label), which is rarely what anyone wants.
//
//instead this works out how bright the background looks to the eye (relative luminance, the
//wcag definition) and takes black or white by whichever has the higher contrast ratio against it.
//that is the accessible choice by construction: the winner always has the better contrast the
//two options can give, and for most colours that clears the wcag AA minimum of 4.5:1

const DARK_TEXT = '#000000'
const LIGHT_TEXT = '#FFFFFF'

//accepts #rgb, #rrggbb, #rrggbbaa (alpha ignored) and rgb()/rgba(). anything else returns null
const parseColor = (color: string): [number, number, number] | null => {
  const value = color.trim().toLowerCase()

  const hex = value.match(/^#([0-9a-f]{3,8})$/)
  if (hex) {
    let digits = hex[1]
    if (digits.length === 3 || digits.length === 4) {
      digits = digits.split('').map(d => d + d).join('')
    }
    if (digits.length !== 6 && digits.length !== 8) return null
    return [
      parseInt(digits.slice(0, 2), 16),
      parseInt(digits.slice(2, 4), 16),
      parseInt(digits.slice(4, 6), 16),
    ]
  }

  const rgb = value.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])]

  return null
}

//how bright a colour looks, from 0 (black) to 1 (white). each channel is linearised first because
//screens do not display brightness in a straight line, then weighted by how sensitive the eye is
//to it (green most, blue least)
const luminance = ([r, g, b]: [number, number, number]) => {
  const linear = (channel: number) => {
    const c = channel / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

//the wcag contrast ratio between two luminances, from 1 (identical) to 21 (black on white)
const contrastRatio = (a: number, b: number) =>
  (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

//the text colour to use on `background`. a colour it cannot read (a name like "red", or undefined
//because a route has no colour yet) gets `fallback`, which defaults to the app's normal text colour
//so nothing breaks - pass theme.text there
export const readableTextColor = (background: string | undefined | null, fallback: string = DARK_TEXT) => {
  if (!background) return fallback
  const rgb = parseColor(background)
  if (!rgb) return fallback

  const bg = luminance(rgb)
  const onDark = contrastRatio(bg, luminance([0, 0, 0]))
  const onLight = contrastRatio(bg, luminance([255, 255, 255]))
  return onDark >= onLight ? DARK_TEXT : LIGHT_TEXT
}

//`color` faded toward `background`, as a solid colour. fading a whole view fades its text as well,
//and black text on a colour that has just gone dark cannot be read. with the result in hand,
//readableTextColor can pick the text for what is really on screen. `keep` is how much of the colour
//stays, 0 to 1. a colour it cannot read comes back as it was
export const fadedColor = (color: string, background: string, keep = 0.55) => {
  const from = parseColor(color)
  const to = parseColor(background)
  if (!from || !to) return color
  return `rgb(${from.map((channel, i) => Math.round(channel * keep + to[i] * (1 - keep))).join(', ')})`
}
