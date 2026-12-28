import React, { useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import type { TestResult } from '../testing/types'
import { TestResultRow } from './TestResultRow'
import { useColors } from '../theme'

interface Props {
  name: string
  results: TestResult[]
  totalDurationMs?: number
  onRunCategory: () => void
  isRunning: boolean
}

export function TestCategoryCard({
  name,
  results,
  totalDurationMs,
  onRunCategory,
  isRunning,
}: Props) {
  const colors = useColors()
  const [expanded, setExpanded] = useState(false)
  const passCount = results.filter((r) => r.status === 'pass').length
  const failCount = results.filter((r) => r.status === 'fail').length
  const total = results.length
  const hasResults = total > 0

  return (
    <View style={[styles.card, { backgroundColor: colors.surface }]}>
      <TouchableOpacity onPress={() => setExpanded(!expanded)} activeOpacity={0.7}>
        <View style={styles.header}>
          <View style={styles.headerContent}>
            <View style={styles.titleRow}>
              <Text style={[styles.chevron, { color: colors.textSecondary }]}>
                {expanded ? '▼' : '▶'}
              </Text>
              <Text style={[styles.categoryName, { color: colors.text }]} numberOfLines={2}>
                {name}
              </Text>
            </View>
            {hasResults && (
              <View style={styles.metaRow}>
                <View style={styles.counts}>
                  {passCount > 0 && (
                    <Text style={[styles.passCount, { color: colors.pass }]}>✓{passCount}</Text>
                  )}
                  {failCount > 0 && (
                    <Text style={[styles.failCount, { color: colors.fail }]}>✗{failCount}</Text>
                  )}
                  <Text style={[styles.totalCount, { color: colors.textSecondary }]}>/{total}</Text>
                </View>
                {totalDurationMs !== undefined && (
                  <Text style={[styles.duration, { color: colors.textSecondary }]}>
                    {totalDurationMs}ms
                  </Text>
                )}
              </View>
            )}
          </View>
          <View style={styles.actions}>
            <TouchableOpacity
              onPress={onRunCategory}
              style={[
                styles.runButton,
                { backgroundColor: colors.button },
                isRunning && styles.runButtonDisabled,
              ]}
              disabled={isRunning}
            >
              <Text style={[styles.runButtonText, { color: colors.onButton }]}>
                {isRunning ? '...' : 'Run'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </TouchableOpacity>
      {expanded && (
        <View style={[styles.testList, { borderTopColor: colors.border }]}>
          {results.length > 0 ? (
            results.map((result) => <TestResultRow key={result.name} result={result} />)
          ) : (
            <Text style={[styles.noResults, { color: colors.textSecondary }]}>
              No results yet — tap Run to execute
            </Text>
          )}
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 8,
    marginHorizontal: 16,
    marginVertical: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 2,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
  },
  headerContent: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    marginLeft: 22,
  },
  chevron: {
    fontSize: 12,
    marginRight: 10,
  },
  categoryName: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '600',
  },
  counts: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 8,
  },
  passCount: {
    fontSize: 13,
    fontWeight: '600',
    marginRight: 4,
  },
  failCount: {
    fontSize: 13,
    fontWeight: '600',
    marginRight: 4,
  },
  totalCount: {
    fontSize: 13,
  },
  duration: {
    fontSize: 12,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 12,
  },
  runButton: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 4,
  },
  runButtonDisabled: {
    opacity: 0.5,
  },
  runButtonText: {
    fontSize: 13,
    fontWeight: '600',
  },
  testList: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  noResults: {
    padding: 14,
    fontSize: 13,
    textAlign: 'center',
  },
})
