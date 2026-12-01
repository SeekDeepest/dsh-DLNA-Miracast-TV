import http from 'node:http'
import { spawnSync } from 'node:child_process'
import { readFileSync, existsSync } from 'node:fs'
import { discover } from './lib/discovery.js'
import { setUri, play, stop, transportState } from './lib/dlna.js'

const file = 'tmp-finite.ts'
if (!existsSync(file)) {
  const result = spawnSync('bin/ffmpeg/ffmpeg.exe', [
    '-y',
    '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25',
    '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
    '-t', '40',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '2500k', '-g', '25',
    '-c:a', 'aac', '-b:a', '96k', '-shortest',
    '-f', 'mpegts', file,
  ], { encoding: 'utf8' })
  if (result.status !== 0) { console.log('ffmpeg failed', result.stderr.slice(-400)); process.exit(1) }
}
const size = readFileSync(file).length
console.log('finite file', size, 'bytes')

const requests = []
const server = http.createServer((req, res) => {
  requests.push({ at: Date.now(), method: req.method, url: req.url, range: req.headers.range, ua: req.headers['user-agent'] })
  console.log('  request', req.method, req.url, 'range=' + req.headers.range)
  if (req.method === 'HEAD') {
    res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Content-Length': size })
    res.end()
    return
  }
  const body = readFileSync(file)
  res.writeHead(200, {
    'Content-Type': 'video/mp2t',
    'Content-Length': size,
    'transferMode.dlna.org': 'Streaming',
    'contentFeatures.dlna.org': 'DLNA.ORG_OP=00;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000',
  })
  res.end(body)
  console.log('  served', size, 'bytes')
})
await new Promise(resolve => server.listen(0, '0.0.0.0', resolve))
const port = server.address().port
const url = `http://192.168.5.48:${port}/finite.ts`
console.log('serving', url)

const devices = await discover()
const tv = devices.find(d => /Samsung/i.test(d.name))
if (!tv) { console.log('no TV'); process.exit(0) }
await stop(tv).catch(() => {})
await setUri(tv, url)
await play(tv)

for (let i = 0; i < 24; i += 1) {
  await new Promise(done => setTimeout(done, 2500))
  const state = await transportState(tv).catch(e => 'err:' + e.message)
  console.log(`  t+${((i + 1) * 2.5).toFixed(0)}s state=${state} requests=${requests.length}`)
}
server.close()