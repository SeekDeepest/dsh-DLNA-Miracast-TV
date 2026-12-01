/**
 * Release self-test: boots the Host half of this bundle against a fake Cordis
 * context and drives the panel API over real HTTP.
 *
 * It installs nothing into a profile, needs no DSH restart, and works before
 * the bundle is published:
 *
 *   node tools/selftest.mjs
 *
 * Set SCREEN_CAST_FFMPEG_URL to a mirror to also exercise the first-run
 * download (a local file server works: it only needs to serve one zip).
 */
import { createServer } from 'node:http'

const { apply } = await import('../index.js')

const routes = []
const fake = {
  inject: (_deps, build) => build({
    effect: factory => {
      const dispose = factory()
      return () => dispose?.()
    },
    webServer: { register: route => (routes.push(route), () => {}) },
  }),
}
apply(fake)

const route = routes.find(entry => entry.path === '/dlna-miracast-tv/api')
if (!route) {
  console.error('FAIL the Host half did not register its API prefix')
  process.exit(1)
}

const server = createServer((req, res) => void route.handler(req, res))
await new Promise(done => server.listen(0, '127.0.0.1', done))
const base = `http://127.0.0.1:${server.address().port}/dlna-miracast-tv/api`

const results = []
const check = (name, passed, detail = '') => {
  results.push({ name, passed, detail })
  console.log(`${passed ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}

const call = async (path, init) => {
  const response = await fetch(base + path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  })
  return { status: response.status, body: await response.json().catch(() => ({})) }
}

const status = await call('/status')
check('GET /status answers', status.status === 200, `phase=${status.body.state?.phase}`)
check('capabilities are complete', Boolean(
  status.body.capabilities
  && Array.isArray(status.body.capabilities.qualities)
  && status.body.capabilities.setup
  && status.body.capabilities.archive === undefined
  && typeof status.body.capabilities.miracast?.supported === 'boolean',
), `setup=${status.body.capabilities?.setup?.phase} miracast=${status.body.capabilities?.miracast?.supported}`)

const blocked = await call('/status', { headers: { Origin: 'http://evil.example' } })
check('a foreign Origin is refused', blocked.status === 403, blocked.body.error)

const unknown = await call('/nope', { method: 'POST' })
check('an unknown endpoint is a 404', unknown.status === 404)

const scan = await call('/discover', { method: 'POST' })
check('POST /discover scans the LAN', scan.status === 200 && Array.isArray(scan.body.devices),
  `${scan.body.devices?.length ?? 0} device(s)`)

if (process.env.SELFTEST_SETUP === '1') {
  const started = await call('/setup/ffmpeg', { method: 'POST' })
  check('POST /setup/ffmpeg starts the download', started.status === 200, started.body.setup?.phase)
  let phase = started.body.setup?.phase
  for (let attempt = 0; attempt < 120 && phase !== 'done' && phase !== 'error'; attempt += 1) {
    await new Promise(done => setTimeout(done, 1000))
    phase = (await call('/status')).body.capabilities?.setup?.phase
  }
  const after = await call('/status')
  check('the download finishes with a usable binary', phase === 'done' && Boolean(after.body.capabilities?.ffmpeg),
    `phase=${phase} ffmpeg=${after.body.capabilities?.ffmpeg ?? 'none'}`)
}

const stop = await call('/stop', { method: 'POST' })
check('POST /stop is a safe no-op when idle', stop.status === 200 && stop.body.ok === true)

server.close()
const failed = results.filter(entry => !entry.passed).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed === 0 ? 0 : 1)