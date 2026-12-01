const base = 'http://127.0.0.1:3080/dlna-miracast-tv/api'
const post = (path, body) => fetch(base + path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: body ? JSON.stringify(body) : undefined,
}).then(r => r.json())
const status = () => fetch(base + '/status').then(r => r.json())

await post('/stop')
const found = await post('/discover')
const tv = (found.devices ?? []).find(d => /Samsung/i.test(d.name))
const quality = process.argv[2] ?? '720p30'
const result = await post('/start', { transport: 'dlna', id: tv.id, quality, audio: false })
console.log('start', quality, '->', result.ok, result.error ?? '')

let seen = 0
for (let i = 0; i < 25; i += 1) {
  await new Promise(done => setTimeout(done, 2000))
  const now = await status()
  const closes = (now.state.stream ?? []).filter(e => e.event === 'close')
  const opens = (now.state.stream ?? []).filter(e => e.event === 'open')
  if (closes.length > seen) {
    const last = closes.at(-1)
    console.log(`  closed after ${last.ms}ms, ${last.bytes} bytes (quality ${quality})`)
    seen = closes.length
    break
  }
  console.log(`  t+${(i + 1) * 2}s viewers=${now.state.viewers} opens=${opens.length}`)
}