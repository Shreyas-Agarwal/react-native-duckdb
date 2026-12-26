// Built around the app icon. Every colour used for text has a contrast of at least 4.5:1 on
// the backgrounds of its theme, and on a light tint of itself.
export const brandLight = {
  // The main buttons: the icon's own orange, and the text on it.
  fill: '#F0702F',
  onFill: '#35150A',
  // Accents, for text, icons, borders and smaller buttons. Text on them uses `on`.
  orange: '#A23D0C',
  blue: '#1F5FA6',
  green: '#1C6E47',
  purple: '#8A3A86',
  on: '#FFFFFF',
}

export const brandDark: Brand = {
  fill: '#F0702F',
  onFill: '#35150A',
  orange: '#FF9560',
  blue: '#82B8F2',
  green: '#6FCF9A',
  purple: '#DE9EDB',
  on: '#17100D',
}

export type Brand = typeof brandLight
export type Accent = 'orange' | 'blue' | 'green' | 'purple'

// The backgrounds are also in Android's colors.xml, for the moment before the app appears.
export const light = {
  background: '#FFFFFF',
  surface: '#FAF4F0',
  surfaceAlt: '#F1E6DF',
  text: '#2A1A14',
  textSecondary: '#6E5A51',
  border: '#E0D1C8',
  error: '#B3261E',
  tabBarBackground: '#FAF4F0',
  tabBarActiveTint: brandLight.orange,
  tabBarInactiveTint: '#6E5A51',
}

export const dark = {
  background: '#17100D',
  surface: '#231915',
  surfaceAlt: '#30231D',
  text: '#F6ECE7',
  textSecondary: '#B5A299',
  border: '#443329',
  error: '#FF8A80',
  tabBarBackground: '#17100D',
  tabBarActiveTint: brandDark.orange,
  tabBarInactiveTint: '#B5A299',
}

export type ColorPalette = typeof light

export const syntaxLight = {
  keyword: brandLight.blue,
  string: brandLight.green,
  number: brandLight.purple,
  function: brandLight.orange,
  comment: light.textSecondary,
  operator: light.textSecondary,
}

export const syntaxDark = {
  keyword: brandDark.blue,
  string: brandDark.green,
  number: brandDark.purple,
  function: brandDark.orange,
  comment: dark.textSecondary,
  operator: dark.textSecondary,
}

export type SyntaxColors = typeof syntaxLight
