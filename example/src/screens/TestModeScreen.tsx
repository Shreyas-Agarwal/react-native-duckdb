import React, { useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { runTestMode } from '../testing/testMode'

export function TestModeScreen({ server }: { server: string }) {
  const [progress, setProgress] = useState('Starting')

  useEffect(() => {
    void runTestMode(server, setProgress)
  }, [server])

  return (
    <View style={styles.container}>
      <Text style={styles.text}>{progress}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#fff' },
  text: { fontSize: 16, textAlign: 'center', color: '#1F2328' },
})
