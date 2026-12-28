#!/usr/bin/env node
// Moves the library to a newer DuckDB release: the pinned source, the extensions that belong to it,
// and the version in the docs. Prints what is left to do by hand, as Markdown.
//
//   node scripts/update-duckdb.mjs            the latest patch release, such as 2.0.1 to 2.0.2
//   node scripts/update-duckdb.mjs v2.2.0     this release
//
// .github/workflows/duckdb-update.yml runs it every week and opens a pull request.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const REPO = 'duckdb/duckdb'
const EXTENSIONS = ['sqlite_scanner', 'httpfs', 'fts', 'vss']
const PIN = 'package/scripts/duckdb-source.json'
const EXTENSION_PINS = 'package/scripts/configure-extensions.js'
const DOCS = ['docs/architecture.md', 'docs/API.md']

const parse = (version) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number)

/** The newest patch release of the version we are on, or undefined if we have it. */
export function newerPatch(current, releases) {
  const [major, minor, patch] = parse(current)
  return releases
    .filter((release) => !release.draft && !release.prerelease)
    .map((release) => ({ tag: release.tag_name, numbers: parse(release.tag_name) }))
    .filter(({ numbers }) => numbers?.[0] === major && numbers[1] === minor && numbers[2] > patch)
    .sort((a, b) => b.numbers[2] - a.numbers[2])[0]?.tag
}

/** What DuckDB's own build uses for an extension. */
export function readExtension(cmake) {
  const tag = /\bGIT_TAG\s+([0-9a-f]{40})\b/.exec(cmake)?.[1]
  return { tag, needsPatches: /\bAPPLY_PATCHES\b/.test(cmake) }
}

/** Replaces the commit of one extension in configure-extensions.js. */
export function setExtension(source, name, tag) {
  const pattern = new RegExp(`(\\n  ${name}: \\{[^}]*?git_tag: ')([0-9a-f]{40})'`)
  const old = pattern.exec(source)?.[2]
  if (!old) throw new Error(`${EXTENSION_PINS} has no git_tag for ${name}`)
  return { old, source: source.replace(pattern, `$1${tag}'`) }
}

async function github(address) {
  const headers = { Accept: 'application/vnd.github+json' }
  if (process.env.GH_TOKEN) headers.Authorization = `Bearer ${process.env.GH_TOKEN}`
  const response = await fetch(`https://api.github.com/repos/${REPO}/${address}`, { headers })
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${address}`)
  return response.json()
}

async function update(root, wanted) {
  const file = (name) => path.join(root, name)
  const current = JSON.parse(readFileSync(file(PIN), 'utf8'))
  const version = wanted || newerPatch(current.version, await github('releases?per_page=100'))
  if (version && !parse(version)) throw new Error(`${version} is not a version such as v2.0.2`)
  if (!version || version === current.version) return undefined

  const { sha: commit } = await github(`commits/${version}`)
  const url = `https://github.com/${REPO}/archive/refs/tags/${version}.tar.gz`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${url}`)
  const archive = Buffer.from(await response.arrayBuffer())
  const sha256 = createHash('sha256').update(archive).digest('hex')

  const notes = []
  let pins = readFileSync(file(EXTENSION_PINS), 'utf8')
  const temporary = mkdtempSync(path.join(tmpdir(), 'update-duckdb-'))
  try {
    const tarball = path.join(temporary, 'duckdb.tar.gz')
    writeFileSync(tarball, archive)
    for (const name of EXTENSIONS) {
      const member = `duckdb-${version.slice(1)}/.github/config/extensions/${name}.cmake`
      const { stdout } = spawnSync('tar', ['-xzOf', tarball, member], { encoding: 'utf8' })
      const { tag, needsPatches } = readExtension(stdout ?? '')
      if (!tag) {
        notes.push(`**${name}:** DuckDB ${version} does not name a commit. Choose one by hand.`)
      } else if (needsPatches) {
        // Our build does not apply patches.
        notes.push(
          `**${name}:** not changed, because DuckDB applies patches to its commit \`${tag}\`. ` +
            `Choose one that contains them, or check that ours still fits.`
        )
      } else {
        pins = setExtension(pins, name, tag).source
      }
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }

  for (const name of DOCS) {
    const text = readFileSync(file(name), 'utf8')
    const changed = text.replaceAll(current.version.slice(1), version.slice(1))
    if (changed === text) {
      notes.push(`**${name}:** does not mention ${current.version.slice(1)} any more.`)
    }
    writeFileSync(file(name), changed)
  }
  writeFileSync(file(EXTENSION_PINS), pins)
  writeFileSync(file(PIN), JSON.stringify({ version, commit, url, sha256 }, null, 2) + '\n')
  return { from: current.version, version, notes }
}

export function describe({ from, version, notes }) {
  return [
    `Updates DuckDB from ${from} to ${version}.`,
    `[Release notes](https://github.com/${REPO}/releases/tag/${version}), ` +
      `[all changes](https://github.com/${REPO}/compare/${from}...${version})`,
    '## Before merging',
    [
      ...notes,
      'Read the release notes for changes in behaviour, and update `docs/upgrading-duckdb.md` if needed.',
      'If the test "Names of fields in a type" fails, update `package/cpp/capi/keywords.hpp`.',
      'After merging, let the builds on `main` finish before the next pull request, so that they save what they compiled.',
    ]
      .map((note) => `- [ ] ${note}`)
      .join('\n'),
  ].join('\n\n')
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const result = await update(path.join(import.meta.dirname, '..'), process.argv[2])
  console.log(result ? describe(result) : 'There is no newer release.')
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `version=${result?.version ?? ''}\n`)
  }
}
