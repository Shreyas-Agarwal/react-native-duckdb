import React, { useState, useEffect, useRef } from 'react'
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Linking,
  ActivityIndicator,
  Platform,
} from 'react-native'
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons'
import { SvgXml } from 'react-native-svg'
import { HybridDuckDB } from 'react-native-duckdb'
import type { Database } from 'react-native-duckdb'
import { SQLHighlighter } from '../components/SQLHighlighter'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme, type Accent } from '../theme'
import { LOGO_SVG } from '../assets/logo'

function getRNVersion(): string {
  const { major, minor, patch } = Platform.constants.reactNativeVersion
  return `${major}.${minor}.${patch}`
}

function getIsNewArch(): boolean {
  return (global as any).__turboModuleProxy != null || (global as any).nativeFabricUIManager != null
}

function getArchLabel(): string {
  return getIsNewArch()
    ? 'New Architecture (Fabric + TurboModules)'
    : 'Legacy Architecture (Bridge)'
}

const REPO_URL = 'https://github.com/Shreyas-Agarwal/react-native-duckdb'
const PKG_VERSION = '0.1.0'

const EXTENSIONS: { name: string; icon: string; accent: Accent; desc: string }[] = [
  {
    name: 'httpfs',
    icon: 'cloud-download-outline',
    accent: 'blue',
    desc: 'Query remote Parquet, CSV & JSON over HTTP/S3',
  },
  {
    name: 'fts',
    icon: 'text-search',
    accent: 'green',
    desc: 'Full-text search with BM25 ranking',
  },
  {
    name: 'vss',
    icon: 'vector-combine',
    accent: 'purple',
    desc: 'Vector similarity search with HNSW indexes',
  },
]

const PEOPLE = [
  { name: 'Shreyas Agarwal', role: 'Maintainer', handle: 'Shreyas-Agarwal' },
  { name: 'Pranshu Chittora', role: 'Original author', handle: 'pranshuchittora' },
]

const LINKS = [
  { label: 'GitHub Repository', icon: 'github', url: REPO_URL },
  { label: 'DuckDB Documentation', icon: 'book-open-outline', url: 'https://duckdb.org/docs/' },
]

export function AboutScreen() {
  const { colors, brand } = useTheme()
  const insets = useSafeAreaInsets()
  const dbRef = useRef<Database | null>(null)
  const [duckdbVersion, setDuckdbVersion] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const db = HybridDuckDB.open(':memory:', {})
        dbRef.current = db
        const result = await db.execute('SELECT version()')
        if (!cancelled && result.rowCount > 0) {
          const colName = result.columnNames[0]
          const rows = result.toRows()
          setDuckdbVersion(String(rows[0][colName]))
        }
      } catch (e) {
        console.error('[AboutScreen] DuckDB version query failed:', e)
        if (!cancelled) setDuckdbVersion('unknown')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
      dbRef.current?.close()
    }
  }, [])

  const openLink = (url: string) => Linking.openURL(url)

  // Opens the repository's bug report form with what the app knows already filled in.
  const reportIssue = () => {
    const fields = {
      template: 'bug_report.yml',
      platform: Platform.OS === 'ios' ? 'iOS' : 'Android',
      os: Platform.OS === 'ios' ? `iOS ${Platform.Version}` : `Android API ${Platform.Version}`,
      versions: `Querfold ${PKG_VERSION}, DuckDB ${duckdbVersion ?? 'unknown'}, React Native ${getRNVersion()}`,
      workflow: 'Bare React Native',
    }
    const query = Object.entries(fields)
      .map(([field, value]) => `${field}=${encodeURIComponent(value)}`)
      .join('&')
    return openLink(`${REPO_URL}/issues/new?${query}`)
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 16 }]}
    >
      {/* Header */}
      <View style={styles.header}>
        <SvgXml xml={LOGO_SVG} width={80} height={80} />
        <Text style={[styles.title, { color: colors.text }]}>Querfold</Text>
        <Text style={[styles.tagline, { color: brand.orange }]}>
          The analytical database in your pocket
        </Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          The example app of react-native-duckdb, powered by DuckDB
        </Text>
      </View>

      {/* Star prompt */}
      <TouchableOpacity
        style={[
          styles.starBanner,
          { backgroundColor: brand.orange + '18', borderColor: brand.orange },
        ]}
        activeOpacity={0.7}
        onPress={() => openLink(REPO_URL)}
      >
        <MaterialCommunityIcons name="star-outline" size={22} color={brand.orange} />
        <Text style={[styles.starText, { color: colors.text }]}>
          If you find this useful, give us a star on GitHub!
        </Text>
        <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textSecondary} />
      </TouchableOpacity>

      {/* Version cards */}
      <Text style={[styles.sectionTitle, { color: colors.text }]}>Versions</Text>
      <View style={[styles.card, { backgroundColor: colors.surface }]}>
        <View style={styles.versionRow}>
          <View style={styles.versionLabel}>
            <MaterialCommunityIcons name="package-variant" size={20} color={brand.orange} />
            <Text style={[styles.versionKey, { color: colors.text }]}>Package</Text>
          </View>
          <Text style={[styles.versionValue, { color: brand.orange }]}>v{PKG_VERSION}</Text>
        </View>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <View style={styles.versionRow}>
          <View style={styles.versionLabel}>
            <MaterialCommunityIcons name="database-outline" size={20} color={brand.orange} />
            <Text style={[styles.versionKey, { color: colors.text }]}>DuckDB Engine</Text>
          </View>
          {loading ? (
            <ActivityIndicator size="small" color={brand.orange} />
          ) : (
            <Text style={[styles.versionValue, { color: brand.orange }]}>{duckdbVersion}</Text>
          )}
        </View>
        <View style={styles.queryHint}>
          <SQLHighlighter sql="SELECT version()" />
        </View>
      </View>

      {/* Runtime Info */}
      <Text style={[styles.sectionTitle, { color: colors.text }]}>Runtime</Text>
      <View style={[styles.card, { backgroundColor: colors.surface }]}>
        <View style={styles.versionRow}>
          <View style={styles.versionLabel}>
            <MaterialCommunityIcons name="react" size={20} color={brand.blue} />
            <Text style={[styles.versionKey, { color: colors.text }]}>React Native</Text>
          </View>
          <Text style={[styles.versionValue, { color: brand.blue }]}>{getRNVersion()}</Text>
        </View>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <View style={styles.versionRow}>
          <View style={styles.versionLabel}>
            <MaterialCommunityIcons name="chip" size={20} color={brand.green} />
            <Text style={[styles.versionKey, { color: colors.text }]}>Architecture</Text>
          </View>
          <Text style={[styles.versionValue, { color: brand.green }]}>
            {getIsNewArch() ? 'New Arch' : 'Bridge'}
          </Text>
        </View>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <View style={styles.versionRow}>
          <View style={styles.versionLabel}>
            <MaterialCommunityIcons name="cellphone" size={20} color={brand.purple} />
            <Text style={[styles.versionKey, { color: colors.text }]}>Platform</Text>
          </View>
          <Text style={[styles.versionValue, { color: brand.purple }]}>
            {Platform.OS} {Platform.Version}
          </Text>
        </View>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <View style={styles.versionRow}>
          <View style={styles.versionLabel}>
            <MaterialCommunityIcons name="lightning-bolt" size={20} color={brand.orange} />
            <Text style={[styles.versionKey, { color: colors.text }]}>Bridge</Text>
          </View>
          <Text style={[styles.versionValue, { color: brand.orange }]}>Nitro Modules (JSI)</Text>
        </View>
      </View>
      <View
        style={[
          styles.archBanner,
          { backgroundColor: brand.green + '18', borderColor: brand.green },
        ]}
      >
        <MaterialCommunityIcons name="check-decagram" size={18} color={brand.green} />
        <Text style={[styles.archText, { color: colors.text }]}>{getArchLabel()}</Text>
      </View>

      {/* Storage Paths */}
      <Text style={[styles.sectionTitle, { color: colors.text }]}>Storage Paths</Text>
      <View style={[styles.card, { backgroundColor: colors.surface }]}>
        <View style={styles.versionRow}>
          <View style={styles.versionLabel}>
            <MaterialCommunityIcons name="folder-outline" size={20} color={brand.orange} />
            <Text style={[styles.versionKey, { color: colors.text }]}>Documents Path</Text>
          </View>
        </View>
        <Text style={[styles.pathValue, { color: colors.textSecondary }]}>
          {HybridDuckDB.documentsPath}
        </Text>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        <View style={styles.versionRow}>
          <View style={styles.versionLabel}>
            <MaterialCommunityIcons name="book-outline" size={20} color={brand.purple} />
            <Text style={[styles.versionKey, { color: colors.text }]}>Library Path</Text>
          </View>
        </View>
        <Text style={[styles.pathValue, { color: colors.textSecondary }]}>
          {HybridDuckDB.libraryPath}
        </Text>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        <View style={styles.versionRow}>
          <View style={styles.versionLabel}>
            <MaterialCommunityIcons name="database-outline" size={20} color={brand.blue} />
            <Text style={[styles.versionKey, { color: colors.text }]}>Database Path</Text>
          </View>
        </View>
        <Text style={[styles.pathValue, { color: colors.textSecondary }]}>
          {HybridDuckDB.databasePath}
        </Text>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        <View style={styles.versionRow}>
          <View style={styles.versionLabel}>
            <MaterialCommunityIcons name="sd" size={20} color={brand.orange} />
            <Text style={[styles.versionKey, { color: colors.text }]}>External Storage</Text>
          </View>
        </View>
        <Text style={[styles.pathValue, { color: colors.textSecondary }]}>
          {HybridDuckDB.externalStoragePath || '(not available)'}
        </Text>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        <View style={styles.versionRow}>
          <View style={styles.versionLabel}>
            <MaterialCommunityIcons name="pin-outline" size={20} color={brand.green} />
            <Text style={[styles.versionKey, { color: colors.text }]}>Default Path</Text>
          </View>
        </View>
        <Text style={[styles.pathValue, { color: colors.textSecondary }]}>
          {HybridDuckDB.defaultPath}
        </Text>
      </View>

      {/* Extensions */}
      <Text style={[styles.sectionTitle, { color: colors.text }]}>Extensions in Example App</Text>
      {EXTENSIONS.map((ext) => (
        <View
          key={ext.name}
          style={[
            styles.extCard,
            { backgroundColor: colors.surface, borderLeftColor: brand[ext.accent] },
          ]}
        >
          <View style={styles.extHeader}>
            <MaterialCommunityIcons name={ext.icon} size={22} color={brand[ext.accent]} />
            <Text style={[styles.extName, { color: colors.text }]}>{ext.name}</Text>
          </View>
          <Text style={[styles.extDesc, { color: colors.textSecondary }]}>{ext.desc}</Text>
        </View>
      ))}

      {/* Links */}
      <Text style={[styles.sectionTitle, { color: colors.text }]}>Links</Text>
      <View style={[styles.card, { backgroundColor: colors.surface }]}>
        {LINKS.map((link, i) => (
          <React.Fragment key={link.url}>
            {i > 0 && <View style={[styles.divider, { backgroundColor: colors.border }]} />}
            <TouchableOpacity
              style={styles.linkRow}
              activeOpacity={0.6}
              onPress={() => openLink(link.url)}
            >
              <MaterialCommunityIcons name={link.icon} size={20} color={brand.blue} />
              <Text style={[styles.linkLabel, { color: colors.text }]}>{link.label}</Text>
              <MaterialCommunityIcons name="open-in-new" size={16} color={colors.textSecondary} />
            </TouchableOpacity>
          </React.Fragment>
        ))}
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <TouchableOpacity style={styles.linkRow} activeOpacity={0.6} onPress={reportIssue}>
          <MaterialCommunityIcons name="bug-outline" size={20} color={brand.blue} />
          <Text style={[styles.linkLabel, { color: colors.text }]}>Report an Issue</Text>
          <MaterialCommunityIcons name="open-in-new" size={16} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {/* People */}
      <Text style={[styles.sectionTitle, { color: colors.text }]}>People</Text>
      <View style={[styles.card, { backgroundColor: colors.surface }]}>
        {PEOPLE.map((person, i) => (
          <React.Fragment key={person.handle}>
            {i > 0 && <View style={[styles.divider, { backgroundColor: colors.border }]} />}
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => openLink(`https://github.com/${person.handle}`)}
            >
              <View style={styles.authorRow}>
                <MaterialCommunityIcons
                  name="account-circle-outline"
                  size={36}
                  color={brand.purple}
                />
                <View style={styles.authorInfo}>
                  <Text style={[styles.authorName, { color: colors.text }]}>{person.name}</Text>
                  <Text style={[styles.authorHandle, { color: colors.textSecondary }]}>
                    {person.role} • @{person.handle}
                  </Text>
                </View>
                <MaterialCommunityIcons name="github" size={20} color={colors.textSecondary} />
              </View>
            </TouchableOpacity>
          </React.Fragment>
        ))}
      </View>

      {/* License */}
      <View style={styles.footer}>
        <Text style={[styles.footerText, { color: colors.textSecondary }]}>
          MIT License, newer parts also Apache-2.0
        </Text>
        <Text style={[styles.footerText, { color: colors.textSecondary, marginTop: 2 }]}>
          Built with React Native, DuckDB and Nitro Modules
        </Text>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 40 },
  header: { alignItems: 'center', marginBottom: 20, paddingTop: 8 },
  title: { fontSize: 22, fontWeight: '700', marginTop: 10 },
  tagline: {
    fontSize: 15,
    fontWeight: '600',
    marginTop: 6,
    textAlign: 'center',
    fontStyle: 'italic',
  },
  subtitle: { fontSize: 13, marginTop: 4, textAlign: 'center' },
  starBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 24,
    gap: 10,
  },
  starText: { flex: 1, fontSize: 14, fontWeight: '500' },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 10 },
  card: { borderRadius: 10, padding: 14, marginBottom: 20 },
  versionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  versionLabel: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  versionKey: { fontSize: 14, fontWeight: '500' },
  versionValue: { fontSize: 14, fontWeight: '700', fontFamily: 'monospace' },
  pathValue: {
    fontSize: 11,
    fontFamily: 'monospace',
    marginTop: -2,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  queryHint: { marginTop: 6, paddingTop: 8, opacity: 0.7 },
  divider: { height: 1, marginVertical: 6 },
  archBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 20,
    gap: 8,
  },
  archText: { flex: 1, fontSize: 13, fontWeight: '500' },
  extCard: {
    borderLeftWidth: 3,
    borderRadius: 10,
    padding: 14,
    marginBottom: 10,
  },
  extHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  extName: { fontSize: 15, fontWeight: '600', fontFamily: 'monospace' },
  extDesc: { fontSize: 13, lineHeight: 18 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  linkLabel: { flex: 1, fontSize: 14 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  authorInfo: { flex: 1 },
  authorName: { fontSize: 16, fontWeight: '600' },
  authorHandle: { fontSize: 13, marginTop: 2 },
  footer: { alignItems: 'center', marginTop: 12, marginBottom: 8 },
  footerText: { fontSize: 12 },
})
