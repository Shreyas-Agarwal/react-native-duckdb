// Checks that the packed library has what an app needs, before it is published. The original
// library's 1.0.0 lacked its build scripts, so iOS apps could not install it.
//
//   node scripts/release/check-pack.mjs zugvogel-1.0.0.tgz
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// Files in package/ that are only there to work on the library.
const NOT_PUBLISHED = [
  /(^|\/)__(tests|fixtures|mocks)__\//,
  /^plugin\/(src\/|tsconfig\.json$)/,
  /^tsconfig(\.build)?\.json$/,
  /^(nitro\.json|react-native\.config\.js)$/,
]

/** Every path that package.json points to. */
export function entryPoints(pkg) {
  const paths = (value) =>
    typeof value === 'string' ? [value] : Object.values(value ?? {}).flatMap(paths)
  const fields = ['main', 'module', 'types', 'react-native', 'exports']
  return fields.flatMap((field) => paths(pkg[field])).map((path) => posix.normalize(path))
}

/**
 * What is wrong with a package that has the files `packed`, when package/ has `tracked` in Git.
 * Returns one line for each problem.
 */
export function problems(packed, tracked, pkg) {
  const has = new Set(packed)
  const inGit = new Set(tracked)
  // A file name without an extension, as in "react-native", stands for any of these.
  const found = (path) => ['', '.ts', '.js'].some((end) => has.has(path + end))

  return [
    ...tracked
      .filter((file) => !has.has(file) && !NOT_PUBLISHED.some((pattern) => pattern.test(file)))
      .map((file) => `missing: ${file}`),
    ...entryPoints(pkg)
      .filter((path) => !found(path))
      .map((path) => `package.json points to ${path}, which is missing`),
    // Only the built JavaScript may come from somewhere else than Git.
    ...packed
      .filter((file) => !inGit.has(file) && !file.startsWith('lib/'))
      .map((file) => `not in Git: ${file}`),
  ]
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL('../../package', import.meta.url))
  const lines = (command, args, options) =>
    execFileSync(command, args, { encoding: 'utf8', ...options })
      .split('\n')
      .filter(Boolean)

  // Every path in an npm tarball starts with "package/".
  const packed = lines('tar', ['-tzf', process.argv[2]]).map((path) =>
    path.replace(/^package\//, '')
  )
  const tracked = lines('git', ['ls-files'], { cwd: root })
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

  const found = problems(packed, tracked, pkg)
  if (found.length > 0) {
    console.error(found.join('\n'))
    process.exit(1)
  }
  console.log(`${packed.length} files, nothing missing`)
}
