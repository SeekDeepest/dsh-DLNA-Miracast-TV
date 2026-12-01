/**
 * The streaming half: a throwaway HTTP server on a LAN port that relays
 * ffmpeg's MPEG-TS output to whoever fetches /live.ts (i.e. the TV).
 *
 * ffmpeg only runs while a viewer is attached, so an idle panel costs nothing
 * and a stopped cast leaves no encoder behind.
 */
import http from 'node:http'
import { spawn } from 'node:child_process'
import { captureArgs, readFailure } from './ffmpeg.js'

const DLNA_FEATURES = 'DLNA.ORG_OP=00;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000'

export class ScreenStreamer {
  constructor(log = () => {}) {
    this.log = log
    this.server = undefined
    this.proc = undefined
    this.clients = new Set()
    this.port = 0
    this.stderrTail = ''
    this.binary = undefined
    this.args = []
    this.onExit = undefined
    this.onViewers = undefined
    // Last few viewer connections, so a TV that drops the stream can be told
    // apart from one that never asked for it.
    this.events = []
  }

  record(entry) {
    this.events.push(entry)
    if (this.events.length > 40) this.events.shift()
  }

  /**
   * Keep the ftyp+moov prefix of the fragmented MP4 as it streams past, so a
   * player that reconnects can be given a parsable head. The prefix ends where
   * the first moof box starts; box sizes tell us when that boundary arrived.
   */
  captureInit(chunk) {
    this.headBuf = Buffer.concat([this.headBuf ?? Buffer.alloc(0), chunk])
    if (this.headBuf.length > 4 * 1024 * 1024) {
      this.init = Buffer.alloc(0)
      return
    }
    let offset = 0
    while (offset + 8 <= this.headBuf.length) {
      const size = this.headBuf.readUInt32BE(offset)
      const type = this.headBuf.toString('latin1', offset + 4, offset + 8)
      if (type === 'moof') {
        this.init = this.headBuf.subarray(0, offset)
        this.log(`mp4 init segment ${this.init.length} bytes`)
        return
      }
      if (size < 8) { this.init = Buffer.alloc(0); return }
      if (offset + size > this.headBuf.length) return
      offset += size
    }
  }

  get viewers() {
    return this.clients.size
  }

  get encoding() {
    return this.proc !== undefined
  }

  /** Bind the relay; the encoder starts on the first viewer. */
  async open({ binary, quality = '1080p25', audio = false, audioDevice, capture = 'ddagrab', container = 'ts' } = {}) {
    if (this.server) return this.port
    this.binary = binary
    this.container = container
    this.events = []
    this.served = 0
    this.args = captureArgs({ quality, audio, audioDevice, capture, container })
    const server = http.createServer((req, res) => this.handle(req, res))
    server.on('clientError', () => { /* a scanning browser or a dropped TV socket */ })
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '0.0.0.0', () => {
        this.port = server.address().port
        resolve()
      })
    })
    this.server = server
    this.log(`relay listening on 0.0.0.0:${this.port}`)
    return this.port
  }

  handle(req, res) {
    const path = (req.url ?? '/').split('?')[0]
    const mp4 = this.container === 'mp4'
    const expected = mp4 ? '/live.mp4' : '/live.ts'
    if (path !== expected && path !== '/live.ts' && path !== '/live.mp4') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('dlna-miracast-tv: not found')
      return
    }
    res.writeHead(200, {
      'Content-Type': mp4 ? 'video/mp4' : 'video/mp2t',
      'transferMode.dlna.org': 'Streaming',
      'contentFeatures.dlna.org': DLNA_FEATURES,
      'Accept-Ranges': 'none',
      'Cache-Control': 'no-store',
      // Keep-alive on purpose: telling a DLNA player to close the socket makes
      // some TVs read one buffer and hang up after ~10 s.
      Connection: 'keep-alive',
    })
    if (req.method === 'HEAD') {
      res.end()
      this.record({ at: Date.now(), event: 'head', ua: req.headers['user-agent'] })
      return
    }
    const opened = Date.now()
    this.record({
      at: opened,
      event: 'open',
      ua: req.headers['user-agent'],
      range: req.headers.range,
      client: req.socket?.remoteAddress,
    })
    this.clients.add(res)
    res.on('close', () => {
      this.clients.delete(res)
      if (this.clients.size === 0) this.pause()
      this.onViewers?.(this.clients.size)
      this.record({ at: Date.now(), event: 'close', ms: Date.now() - opened, bytes: res.socket?.bytesWritten })
    })
    this.onViewers?.(this.clients.size)
    // A live fragmented MP4 needs its ftyp+moov header before the fragments,
    // and some players (Coocaa's) reopen the socket every second or so. Hand
    // each newcomer the same header instead of a mid-stream fragment.
    if (this.init && this.init.length > 0) {
      try { res.write(this.init) } catch { /* the player hung up already */ }
    }
    this.ensureEncoder()
    this.resume()
  }

  ensureEncoder() {
    if (this.proc || !this.binary) return
    const proc = spawn(this.binary, this.args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    this.proc = proc
    this.stderrTail = ''
    proc.stdout.pause()
    proc.stdout.on('data', (chunk) => {
      this.served += chunk.length
      if (this.container === 'mp4' && !this.init) this.captureInit(chunk)
      for (const client of this.clients) {
        if (client.writableEnded || client.destroyed) continue
        try { client.write(chunk) } catch { /* the viewer went away mid-write */ }
      }
    })
    proc.stdout.on('end', () => {
      for (const client of this.clients) {
        try { client.end() } catch { /* already gone */ }
      }
    })
    proc.stderr.on('data', (data) => {
      this.stderrTail = `${this.stderrTail}${data}`.slice(-4000)
    })
    proc.on('error', (error) => {
      this.stderrTail = `${this.stderrTail}\n${error.message}`
    })
    proc.on('exit', (code) => {
      const reason = code === 0 ? 'encoding finished' : readFailure(this.stderrTail)
      this.proc = undefined
      this.onExit?.({ code, reason })
    })
    this.log('ffmpeg started')
  }

  pause() {
    this.proc?.stdout.pause()
  }

  resume() {
    this.proc?.stdout.resume()
  }

  async close() {
    const proc = this.proc
    this.proc = undefined
    if (proc) {
      try { proc.kill('SIGKILL') } catch { /* already exited */ }
    }
    for (const client of this.clients) {
      try { client.destroy() } catch { /* already closed */ }
    }
    this.clients.clear()
    const server = this.server
    this.server = undefined
    if (!server) return
    await new Promise((resolve) => {
      const done = setTimeout(resolve, 1500)
      server.closeAllConnections?.()
      server.close(() => {
        clearTimeout(done)
        resolve()
      })
    })
  }
}