import React from 'react'
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import './tests/build.test'
import './tests/lifecycle.test'
import './tests/close.test'
import './tests/concurrent.test'
import './tests/errors.test'
import './tests/query.test'
import './tests/transaction.test'
import './tests/types.test'
import './tests/columnar.test'
import './tests/exactvalues.test'
import './tests/exactresults.test'
import './tests/exacterrors.test'
import './tests/streaming.test'
import './tests/sqlbehaviour.test'
import './tests/appender.test'
import './tests/filequery.test'
import './tests/extensions.test'
import './tests/cancel.test'
import './tests/namedparams.test'
import './tests/profiling.test'
import './tests/progress.test'
import './tests/remote.test'
import './tests/fts.test'
import './tests/vss.test'
import './tests/paths.test'
import './tests/benchmark.test'
import { ThemeProvider, useTheme } from './theme'
import { TabNavigator } from './navigation/TabNavigator'
import { TestModeScreen } from './screens/TestModeScreen'

function AppContent() {
  const { colors, isDark } = useTheme()

  const navTheme = {
    ...(isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(isDark ? DarkTheme : DefaultTheme).colors,
      primary: colors.tabBarActiveTint,
      background: colors.background,
      card: colors.surface,
      text: colors.text,
      border: colors.border,
      notification: colors.error,
    },
  }

  return (
    <NavigationContainer theme={navTheme}>
      <TabNavigator />
    </NavigationContainer>
  )
}

// testServer is set when example/device-tests/run.mjs starts the app.
export default function App({ testServer }: { testServer?: string }) {
  if (testServer) return <TestModeScreen server={testServer} />

  return (
    <ThemeProvider>
      <KeyboardProvider>
        <AppContent />
      </KeyboardProvider>
    </ThemeProvider>
  )
}
