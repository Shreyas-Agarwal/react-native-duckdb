import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { describe, newerPatch, readExtension, setExtension } from './update-duckdb.mjs'

const OLD = 'a'.repeat(40)
const NEW = 'b'.repeat(40)
const release = (tag_name, other = {}) => ({ tag_name, draft: false, prerelease: false, ...other })

test('takes the newest patch release of the same version', () => {
  const releases = ['v2.1.0', 'v2.0.9', 'v2.0.10', 'v1.5.7', 'v2.0.1', 'nightly'].map((tag) =>
    release(tag)
  )
  assert.equal(newerPatch('v2.0.1', releases), 'v2.0.10')
  assert.equal(newerPatch('v2.0.10', releases), undefined)
})

test('ignores drafts and previews', () => {
  const releases = [release('v2.0.2', { draft: true }), release('v2.0.3', { prerelease: true })]
  assert.equal(newerPatch('v2.0.1', releases), undefined)
})

test('reads the commit of an extension, and whether it needs patches', () => {
  const cmake = `duckdb_extension_load(fts\n  LOAD_TESTS\n  GIT_TAG ${NEW}\n  APPLY_PATCHES\n)`
  assert.deepEqual(readExtension(cmake), { tag: NEW, needsPatches: true })
  assert.deepEqual(readExtension(''), { tag: undefined, needsPatches: false })
})

test('changes only the extension it is asked to', () => {
  const source = `{\n  fts: {\n    // Why.\n    git_tag: '${OLD}',\n  },\n  vss: {\n    git_tag: '${OLD}',\n  },\n}`
  const changed = setExtension(source, 'vss', NEW).source
  assert.equal(changed, source.replace(new RegExp(`${OLD}(?![^]*${OLD})`), NEW))
  assert.throws(() => setExtension(source, 'httpfs', NEW), /no git_tag for httpfs/)
})

test('finds every extension in the real file', () => {
  const file = new URL('../package/scripts/configure-extensions.js', import.meta.url)
  const source = readFileSync(file, 'utf8')
  for (const name of ['sqlite_scanner', 'httpfs', 'fts', 'vss']) {
    assert.match(setExtension(source, name, NEW).old, /^[0-9a-f]{40}$/)
  }
})

test('lists what is left to do', () => {
  const text = describe({ from: 'v2.0.1', version: 'v2.0.2', notes: ['**fts:** look at this.'] })
  assert.match(text, /from v2\.0\.1 to v2\.0\.2/)
  assert.match(text, /- \[ \] \*\*fts:\*\* look at this\./)
})
