// The npm tag of a version, as docs/decisions/0010-android-first-releases.md gives it.
// Prints it, or stops for a version that we do not publish.
import { pathToFileURL } from 'node:url'

export function npmTag(version) {
  const match = /^\d+\.\d+\.\d+(?:-(alpha|beta)\.\d+)?$/.exec(version)
  if (!match) throw new Error(`${version} is not a version such as 1.0.0 or 1.0.0-beta.1`)
  return match[1] ?? 'latest'
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(npmTag(process.argv[2]))
}
