// Writes every size of the app icon and splash logo from icon.svg and icon-small.svg.
// Needs Google Chrome. Run from anywhere: node example/icon/export.mjs
//
// The background colour is also in Android's colors.xml and iOS's LaunchScreen.storyboard.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'

const BACKGROUND = '#f0702f'
const SMALL = 40

const example = fileURLToPath(new URL('..', import.meta.url))
const res = 'android/app/src/main/res'
const assets = 'ios/RNDuckDBExample/Images.xcassets'
const icon = readFileSync(new URL('icon.svg', import.meta.url), 'utf8')
const iconSmall = readFileSync(new URL('icon-small.svg', import.meta.url), 'utf8')

// The drawing is on Android's 108-unit canvas, of which launchers show the middle 72.
const SHOWN = '18 18 72 72'

function drawing(size, { viewBox = SHOWN, background = '' } = {}) {
  return (size <= SMALL ? iconSmall : icon)
    .replace('viewBox="0 0 108 108"', `viewBox="${viewBox}" width="${size}" height="${size}"`)
    .replace(/(<svg[^>]*>)/, `$1${background}`)
}

const square = `<rect width="108" height="108" fill="${BACKGROUND}"/>`
const rounded = `<rect x="18" y="18" width="72" height="72" rx="15" fill="${BACKGROUND}"/>`

const images = []

// iOS app icon. The App Store does not accept an alpha channel here.
const appIcon = `${assets}/AppIcon.appiconset`
for (const image of JSON.parse(readFileSync(join(example, appIcon, 'Contents.json'))).images) {
  const size = Math.round(parseFloat(image.size) * parseFloat(image.scale))
  images.push({
    path: `${appIcon}/${image.filename}`,
    size,
    opaque: true,
    svg: drawing(size, { background: square }),
  })
}

// iOS splash logo, 125 points in LaunchScreen.storyboard.
for (const [suffix, scale] of Object.entries({ '': 1, '@2x': 2, '@3x': 3 })) {
  const size = 125 * scale
  images.push({
    path: `${assets}/SplashLogo.imageset/splash-logo${suffix}.png`,
    size,
    svg: drawing(size),
  })
}

// Android 7 launchers, which have no adaptive icons.
for (const [density, size] of Object.entries({
  mdpi: 48,
  hdpi: 72,
  xhdpi: 96,
  xxhdpi: 144,
  xxxhdpi: 192,
})) {
  images.push({
    path: `${res}/mipmap-${density}/ic_launcher.png`,
    size,
    svg: drawing(size, { viewBox: '16 16 76 76', background: rounded }),
  })
}

// Chrome only writes PNG files with an alpha channel, so these are put together from RGB pixels.
function pngWithoutAlpha(size, pixels) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const checksum = Buffer.alloc(4)
    checksum.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, checksum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header.set([8, 2], 8) // 8 bits per channel, RGB
  const rows = []
  for (let y = 0; y < size; y++) {
    rows.push(Buffer.from([0]), pixels.subarray(y * size * 3, (y + 1) * size * 3))
  }
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// Chrome draws each SVG on a canvas and returns the images as text.
function render(list) {
  const page = `<!doctype html><pre id="out"></pre><script>
const list = ${JSON.stringify(list.map(({ svg, size, opaque }) => ({ svg, size, opaque })))}
Promise.all(list.map(async ({ svg, size, opaque }) => {
  const image = new Image()
  image.src = 'data:image/svg+xml,' + encodeURIComponent(svg)
  await image.decode()
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size })
  const context = canvas.getContext('2d')
  context.drawImage(image, 0, 0, size, size)
  if (opaque) {
    const { data } = context.getImageData(0, 0, size, size)
    let pixels = ''
    for (let i = 0; i < data.length; i += 4) pixels += String.fromCharCode(data[i], data[i + 1], data[i + 2])
    return btoa(pixels)
  }
  return canvas.toDataURL('image/png').split(',')[1]
})).then((files) => (document.getElementById('out').textContent = files.join(' ')))
</script>`.replace(/<\/svg>/g, '<\\/svg>')
  const folder = mkdtempSync(join(tmpdir(), 'querfold-icon-'))
  try {
    const file = join(folder, 'page.html')
    writeFileSync(file, page)
    const html = execFileSync(
      process.env.CHROME ?? 'google-chrome',
      [
        '--headless',
        `--user-data-dir=${join(folder, 'profile')}`,
        '--virtual-time-budget=10000',
        '--dump-dom',
        pathToFileURL(file).href,
      ],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }
    )
    const files = html.match(/<pre id="out">([^<]+)<\/pre>/)?.[1].split(' ') ?? []
    if (files.length !== list.length) {
      throw new Error(`Chrome drew ${files.length} of ${list.length} images`)
    }
    return files.map((data, i) => {
      const bytes = Buffer.from(data, 'base64')
      return list[i].opaque ? pngWithoutAlpha(list[i].size, bytes) : bytes
    })
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

render(images).forEach((png, i) => writeFileSync(join(example, images[i].path), png))

// Android 8 and newer draw the icon from vectors.
const paths = [
  ...icon.matchAll(/<path id="(\w+)" fill="(#\w+)".*? stroke-width="([\d.]+)".*? d="(.+?)"/g),
]
if (paths.length !== 3) throw new Error('icon.svg no longer has the 3 paths this script expects')

function vector(shapes) {
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by example/icon/export.mjs. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
${shapes
  .map(
    ({ color, width, d }) => `    <path
        android:fillColor="${color}"
        android:strokeColor="${color}"
        android:strokeWidth="${width}"
        android:strokeLineJoin="round"
        android:pathData="${d}" />`
  )
  .join('\n')}
</vector>
`
}

const shapes = paths.map(([, id, color, width, d]) => ({ id, color, width, d }))
writeFileSync(join(example, res, 'drawable/ic_launcher_foreground.xml'), vector(shapes))
// Android tints this one, so the selected cell is left out to stay visible.
writeFileSync(
  join(example, res, 'drawable/ic_launcher_monochrome.xml'),
  vector(shapes.filter(({ id }) => id !== 'selected').map((s) => ({ ...s, color: '#000000' })))
)

// The logo on the About screen.
const logo = drawing(80, { background: rounded }).slice(icon.indexOf('<svg'))
writeFileSync(
  join(example, 'src/assets/logo.ts'),
  `// Written by example/icon/export.mjs.\nexport const LOGO_SVG = \`${logo}\`\n`
)

console.log(`Wrote ${images.length} images, 2 Android drawables and the About screen's logo.`)
