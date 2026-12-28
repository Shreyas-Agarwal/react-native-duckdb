import assert from 'node:assert/strict'
import { test } from 'node:test'
import { problems } from './check-pack.mjs'
import { npmTag } from './npm-tag.mjs'

test('gives each kind of version its npm tag', () => {
  assert.equal(npmTag('1.0.0-alpha.1'), 'alpha')
  assert.equal(npmTag('1.0.0-beta.12'), 'beta')
  assert.equal(npmTag('1.2.3'), 'latest')
})

test('refuses other versions, so that none becomes "latest" by mistake', () => {
  for (const version of ['1.0.0-rc.1', '1.0.0-beta', 'v1.0.0', '1.0', '']) {
    assert.throws(() => npmTag(version), /is not a version/)
  }
})

const pkg = {
  main: './lib/commonjs/index.js',
  'react-native': './src/index',
  exports: { '.': { require: { default: './lib/commonjs/index.js' } } },
}
const tracked = ['package.json', 'src/index.ts', 'scripts/download.js', 'tsconfig.json']
const packed = ['package.json', 'src/index.ts', 'scripts/download.js', 'lib/commonjs/index.js']

test('accepts a complete package', () => {
  assert.deepEqual(problems(packed, tracked, pkg), [])
})

test('reports a missing script, and a build that did not run', () => {
  const incomplete = ['package.json', 'src/index.ts']
  assert.deepEqual(problems(incomplete, tracked, pkg), [
    'missing: scripts/download.js',
    'package.json points to lib/commonjs/index.js, which is missing',
    'package.json points to lib/commonjs/index.js, which is missing',
  ])
})

test('reports a file that is not in Git', () => {
  assert.deepEqual(problems([...packed, 'scripts/.env'], tracked, pkg), [
    'not in Git: scripts/.env',
  ])
})
