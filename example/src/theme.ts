import { useColorScheme } from 'react-native'

// Every colour used for text has a contrast of at least 4.5:1 on the backgrounds of its theme.
// The backgrounds are also in Android's colors.xml, for the moment before the app appears.
const light = {
  background: '#FFFFFF',
  surface: '#FAF4F0',
  text: '#2A1A14',
  textSecondary: '#6E5A51',
  border: '#E0D1C8',
  pass: '#1C6E47',
  fail: '#B3261E',
  button: '#F0702F',
  onButton: '#35150A',
}

const dark: typeof light = {
  background: '#17100D',
  surface: '#231915',
  text: '#F6ECE7',
  textSecondary: '#B5A299',
  border: '#443329',
  pass: '#6FCF9A',
  fail: '#FF8A80',
  button: '#F0702F',
  onButton: '#35150A',
}

export function useColors() {
  return useColorScheme() === 'dark' ? dark : light
}
