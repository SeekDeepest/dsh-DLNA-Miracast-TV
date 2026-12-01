/**
 * Host half of the Screen Cast bundle.
 *
 * It owns everything that cannot live in a browser page: SSDP discovery, the
 * ffmpeg encoder, the LAN relay the TV fetches, and the DLNA control calls.
 * The sidebar panel talks to it over a small JSON route.
 */
import { spawnSync } from 'node:child_process'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { discover, localAddress } from './lib/discovery.js'
import * as dlna from './lib/dlna.js'
import { ddagrabSupported, ffmpegPath, parseDshowDevices, pickAudioDevice, QUALITIES } from './lib/ffmpeg.js'
import { DISPLAY_MODES, setDisplayMode } from './lib/display.js'
import { castSession, miracastSupport, openCastPanel, pinSecondary, resetBaseline, screenLayout, wlanInfo } from './lib/miracast.js'
import { ScreenStreamer } from './lib/streamer.js'
import { FfmpegSetup, FFMPEG_ZIP_BYTES, FFMPEG_ZIP_URL, ffmpegSize } from './lib/setup.js'

const pluginRoot = dirname(fileURLToPath(import.meta.url))
const API_PREFIX = '/dlna-miracast-tv/api'
const MAX_BODY_BYTES = 64 * 1024

function isLoopback(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

/**
 * The route is registered on the raw web server, which is not behind the
 * harness's page token, so it has to defend itself: only this machine's page
 * may drive it, and a browser Origin must match the Host it talks to.
 */
function requestAllowed(req) {
  const remote = req.socket?.remoteAddress ?? ''
  if (!isLoopback(remote)) return false
  const origin = req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === (req.headers.host ?? '')
  } catch {
    return false
  }
}

function json(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('request body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new Error('request body is not valid JSON'))
      }
    })
    req.on('error', reject)
  })
}

/** True when the device description URL still answers (a live renderer). */
async function reachable(location) {
  if (!location) return false
  try {
    const response = await fetch(location, { signal: AbortSignal.timeout(1200) })
    await response.arrayBuffer()
    return response.ok
  } catch {
    return false
  }
}

/** Audio devices that could carry system sound into the encoder. */
function detectAudioDevices(binary) {
  if (!binary) return []
  const probe = spawnSync(binary, ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy'], {
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true,
  })
  return parseDshowDevices(`${probe.stdout ?? ''}${probe.stderr ?? ''}`)
}

/**
 * @param ctx - Host plugin context.
 */
export function apply(ctx) {
  const streamer = new ScreenStreamer()
  // A store install ships without the encoder, so the panel offers a one-time
  // download into the plugin's own bin folder the first time DLNA is used.
  const setup = new FfmpegSetup({ root: pluginRoot })
  const state = {
    phase: 'idle',
    transport: null,
    device: undefined,
    url: undefined,
    startedAt: undefined,
    error: undefined,
    quality: '1080p25',
    audio: false,
    viewers: 0,
    encoding: false,
    displayMode: undefined,
  }
  let devices = []
  let lastDiscoveryAt = 0
  // Which container each device accepted last time: 'ts' or 'mp4'.
  const containerPrefs = new Map()

  /** Resolves true once the TV has really been reading the stream, so a renderer
   *  that opens, sniffs and hangs up is not mistaken for a working one.
   *  A Coocaa player re-opens the socket every second or so, so "kept a viewer
   *  for N seconds" would be false there; bytes pulled is what counts. */
  async function waitForViewer(ms, minBytes = 2_000_000) {
    const deadline = Date.now() + ms
    while (Date.now() < deadline) {
      if (streamer.served >= minBytes) return true
      await new Promise(done => setTimeout(done, 250))
    }
    return streamer.served >= minBytes
  }

  streamer.onViewers = (count) => {
    state.viewers = count
    state.encoding = streamer.encoding
    // The stream only becomes "casting" once the TV actually pulls it; until
    // then the panel stays honest about still being in the handshake.
    if (count > 0 && state.phase === 'connecting') state.phase = 'casting'
  }
  streamer.onExit = ({ reason }) => {
    state.encoding = false
    if (state.phase === 'casting' && state.transport === 'dlna') {
      state.phase = 'error'
      state.error = reason
    }
  }

  function reset() {
    state.phase = 'idle'
    state.transport = null
    state.device = undefined
    state.url = undefined
    state.startedAt = undefined
    state.error = undefined
    state.viewers = 0
    state.encoding = false
    state.displayMode = undefined
    state.link = undefined
    state.container = undefined
  }

  async function stopCasting() {
    const device = state.device
    if (state.transport === 'dlna' && device) {
      try { await dlna.stop(device) } catch { /* the TV may already have dropped it */ }
    }
    let disconnected = true
    if (state.transport === 'miracast') {
      // Only touch the desktop when a wireless session really is live: on a
      // machine with a second physical monitor, /internal would switch that
      // one off too.
      if (castSession().active) {
        // PC-screen-only is the one shell switch that actually ends a wireless
        // display: it takes the sink out of the desktop, and Windows drops the
        // Wi-Fi Direct link with it.
        try { setDisplayMode('internal') } catch { /* reported below */ }
        for (let attempt = 0; attempt < 8; attempt += 1) {
          await new Promise(done => setTimeout(done, 400))
          if (!castSession().active) break
        }
        disconnected = !castSession().active
      }
      resetBaseline()
    }
    await streamer.close()
    reset()
    state.disconnected = disconnected
    return { disconnected }
  }

  async function startDlna({ id, quality, audio, container = 'auto' }) {
    let device = devices.find(entry => entry.id === id)
    if (!device) throw new Error('device not found; rescan first')
    // TVs that publish their renderer from a casting app (Coocaa / bilibili SDK)
    // hand out a new port every time the app restarts, so a remembered address
    // goes stale within minutes. Ask the network once more before using it.
    if (device.stale || !(await reachable(device.location))) {
      const again = await discover({ timeoutMs: 3000, attempts: 2 })
      const current = again.find(entry => entry.address === device.address && entry.name === device.name)
      if (!current) {
        throw new Error(`${device.name} is not answering right now — open its casting app and scan again`)
      }
      device = current
      devices = [...devices.filter(entry => entry.id !== id), current]
    }
    // While the TV mirrors this PC it has no free DLNA player: SetAVTransportURI
    // simply hangs until the client times out. Free the TV first.
    if (castSession().active) {
      try { setDisplayMode('internal') } catch { /* the SOAP retry below reports it */ }
      for (let attempt = 0; attempt < 8; attempt += 1) {
        await new Promise(done => setTimeout(done, 400))
        if (!castSession().active) break
      }
      resetBaseline()
      state.displayMode = undefined
    }
    const binary = ffmpegPath()
    if (!binary) throw new Error('ffmpeg is missing: download it from the panel (one-time, about 196 MB) or point SCREEN_CAST_FFMPEG at ffmpeg.exe')
    const address = localAddress()
    if (!address) throw new Error('no LAN address to serve the stream from')
    const audioNames = audio ? detectAudioDevices(binary) : []
    const audioDevice = audio ? pickAudioDevice(audioNames) : undefined
    if (audio && !audioDevice) throw new Error('no system-sound recording device was found')
    const capture = ddagrabSupported(binary) ? 'ddagrab' : 'gdigrab'
    // Coocaa / bilibili renderers take MPEG-TS for a few hundred milliseconds
    // and hang up, but stream a fragmented MP4 happily; Samsung is the other way
    // round. Remember which container a device accepted so the second cast does
    // not pay for the probe.
    const deviceKey = `${device.address}|${device.name}`
    const preferred = container === 'auto' ? (containerPrefs.get(deviceKey) ?? 'ts') : container
    const order = container === 'auto'
      ? [preferred, preferred === 'mp4' ? 'ts' : 'mp4']
      : [preferred]
    state.quality = quality
    state.audio = audio
    state.transport = 'dlna'
    state.phase = 'connecting'
    state.error = undefined
    for (const [index, choice] of order.entries()) {
      const last = index === order.length - 1
      // A failed attempt calls reset(), so every pass re-states the session.
      state.device = device
      state.transport = 'dlna'
      state.quality = quality
      state.audio = audio
      state.phase = 'connecting'
      state.error = undefined
      const port = await streamer.open({
        binary, quality, audio, audioDevice, capture, container: choice,
      })
      const url = `http://${address}:${port}/${choice === 'mp4' ? 'live.mp4' : 'live.ts'}`
      state.container = choice
      state.url = url
      try {
        // A TV that just finished another session rejects Play with
        // "Transition not available" or ignores the control request for a while,
        // so park it first and retry once.
        try { await dlna.stop(device) } catch { /* nothing was playing */ }
        const retryOnce = async (call) => {
          try {
            return await call()
          } catch (error) {
            if (!/did not answer/i.test(String(error?.message))) throw error
            await new Promise(done => setTimeout(done, 1500))
            return await call()
          }
        }
        const mime = choice === 'mp4' ? 'video/mp4' : 'video/mp2t'
        await retryOnce(() => dlna.setUri(device, url, { mime }))
        try {
          await dlna.play(device)
        } catch (error) {
          if (!/transition|did not answer/i.test(String(error.message))) throw error
          await dlna.stop(device)
          await retryOnce(() => dlna.play(device))
        }
      } catch (error) {
        await streamer.close()
        reset()
        if (last) throw error
        continue
      }
      if (last || container !== 'auto') break
      if (await waitForViewer(6500)) {
        containerPrefs.set(deviceKey, choice)
        break
      }
      // Nothing fetched the stream: the device refuses this container (or is a
      // stub). Tear it down and try the other one.
      try { await dlna.stop(device) } catch { /* it never played */ }
      await streamer.close()
      reset()
    }
    state.device = device
    state.transport = 'dlna'
    state.startedAt = Date.now()
    // Some renderers accept every SOAP request and then never open the stream
    // (Coocaa's port-1534 stack does exactly that). Say so instead of leaving
    // the panel on "connecting" forever.
    const deviceAtStart = device
    setTimeout(() => {
      if (state.device !== deviceAtStart || streamer.served >= 500_000) return
      if (state.phase !== 'connecting' && state.phase !== 'casting') return
      state.phase = 'error'
      state.error = `${deviceAtStart.name} accepted the request but never pulled the stream — it is probably a stub DLNA renderer; use the system mirror (Miracast) for this TV`
    }, 12000).unref?.()
  }

  async function startMiracast() {
    resetBaseline()
    const result = await openCastPanel()
    state.transport = 'miracast'
    state.device = undefined
    state.url = undefined
    state.phase = result.opened ? 'guided' : 'error'
    state.error = result.opened ? undefined : (result.error ?? 'the system cast panel could not be opened')
    state.startedAt = result.opened ? Date.now() : undefined
    return result
  }

  /** The cast surface says nothing about the TV, so watch for the extra display. */
  let lastSessionCheck = 0
  async function syncMiracastSession() {
    if (state.transport === 'dlna') return
    const wait = state.phase === 'casting' ? 2500 : 5000
    if (Date.now() - lastSessionCheck < wait) return
    lastSessionCheck = Date.now()
    const session = castSession()
    if (session.active) {
      state.transport = 'miracast'
      state.device = undefined
      // Wireless display shares the radio with the normal Wi-Fi link, so a
      // 2.4 GHz association shows up as lag. Report the numbers, not a guess.
      state.link = {
        p2pMbps: session.p2pMbps,
        ...wlanInfo(),
      }
      if (state.phase !== 'casting') {
        state.phase = 'casting'
        state.error = undefined
        state.startedAt = state.startedAt ?? Date.now()
        // A new wireless display lands as an extended desktop ??an empty TV. Mirror
        // it once so the first thing the user sees is their own screen.
        if (state.displayMode !== 'clone') {
          try {
            setDisplayMode('clone')
            state.displayMode = 'clone'
          } catch { /* the user can still pick a mode in the panel */ }
        }
      }
      return
    }
    // The link dropped (TV off, or the user disconnected): stop claiming a cast.
    if (state.phase === 'casting') {
      state.phase = 'idle'
      state.startedAt = undefined
      state.displayMode = undefined
      state.link = undefined
    }
  }

  const capabilities = () => {
    const band = wlanInfo().band
    return {
      ffmpeg: ffmpegPath() ?? null,
      // Everything the panel needs to explain and run the one-time FFmpeg setup.
      setup: {
        ...setup.state,
        destination: setup.destination,
        size: ffmpegSize(pluginRoot),
        archive: { url: FFMPEG_ZIP_URL, bytes: FFMPEG_ZIP_BYTES },
      },
      miracast: miracastSupport(),
      localAddress: localAddress(),
      qualities: Object.keys(QUALITIES),
      band,
      // A TV that pulls MPEG-TS over congested 2.4 GHz Wi-Fi gives up around
      // 5 MB, so start at the preset that actually fits that link.
      suggestedQuality: band === '2.4 GHz' ? '720p25' : '1080p25',
    }
  }

  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const route = url.pathname.slice(API_PREFIX.length) || '/'
    const method = req.method ?? 'GET'
    if (!requestAllowed(req)) {
      json(res, 403, {
        ok: false,
        error: 'dlna-miracast-tv only answers the local harness page',
      })
      return
    }
    try {
      if (method === 'GET' && route === '/status') {
        state.encoding = streamer.encoding
        // Only the tail matters: it answers "did the TV connect, and did it hang
        // up?" without needing the host console.
        state.stream = streamer.events.slice(-10)
        state.served = streamer.served
        await syncMiracastSession()
        json(res, 200, { ok: true, state, capabilities: capabilities() })
        return
      }
      if (method === 'POST' && route === '/discover') {
        const merged = await discover({ known: devices })
        // A device that answered once stays listed (greyed) while it is quiet,
        // instead of vanishing from the panel between two scans. Such TVs often
        // publish a renderer on a port that changes every time their casting app
        // restarts, so only remember a device whose address still answers, and
        // keep one entry per name on a host.
        const fresh = new Set(merged.map(entry => `${entry.address}|${entry.name}`))
        const remembered = []
        for (const previous of devices) {
          const key = `${previous.address}|${previous.name}`
          if (fresh.has(key)) continue
          if (!(await reachable(previous.location))) continue
          remembered.push({ ...previous, stale: true })
          fresh.add(key)
        }
        devices = [...merged, ...remembered].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
        lastDiscoveryAt = Date.now()
        json(res, 200, { ok: true, devices, discoveredAt: lastDiscoveryAt })
        return
      }
      if (method === 'POST' && route === '/start') {
        const body = await readJsonBody(req)
        const quality = QUALITIES[body.quality] ? body.quality : '1080p25'
        if (state.phase === 'casting' || state.phase === 'connecting') {
          throw new Error('a cast is already running')
        }
        if (body.transport === 'miracast') {
          const result = await startMiracast()
          json(res, 200, { ok: true, state, guidance: result })
          return
        }
        await startDlna({
          id: body.id,
          quality,
          audio: Boolean(body.audio),
          container: ['auto', 'ts', 'mp4'].includes(body.container) ? body.container : 'auto',
        })
        json(res, 200, { ok: true, state })
        return
      }
      if (method === 'POST' && route === '/stop') {
        const transport = state.transport
        const result = await stopCasting()
        json(res, 200, {
          ok: true,
          state,
          note: transport === 'miracast' && !result.disconnected
            ? 'the wireless display is still attached; turn it off in quick settings or on the TV'
            : undefined,
        })
        return
      }
      if (method === 'POST' && route === '/reconnect') {
        // The shell renegotiates the wireless display from scratch, which is the
        // reliable way back from a black TV after a resolution change. Skip the
        // teardown when nothing is live, so a second physical monitor survives.
        if (castSession().active) {
          try { setDisplayMode('internal') } catch { /* keep going, the panel below decides */ }
          await new Promise(done => setTimeout(done, 1200))
          resetBaseline()
        }
        const result = await openCastPanel()
        state.transport = 'miracast'
        state.phase = result.opened ? 'guided' : 'error'
        state.error = result.opened ? undefined : (result.error ?? 'the system cast panel could not be opened')
        json(res, 200, { ok: result.opened, ...result, state })
        return
      }
      if (method === 'POST' && route === '/cast-panel') {
        const result = await openCastPanel()
        state.transport = 'miracast'
        state.phase = result.opened ? 'guided' : 'error'
        state.error = result.opened ? undefined : (result.error ?? 'the system cast panel could not be opened')
        json(res, 200, { ok: true, ...result, state })
        return
      }
      if (method === 'POST' && route === '/display') {
        const body = await readJsonBody(req)
        const result = setDisplayMode(body.mode)
        state.displayMode = result.mode
        // Extend needs a moment before the extra display exists, and it only
        // shows anything once it is driven at a mode the sink accepts.
        let pinned
        if (body.mode === 'extend') {
          await new Promise(done => setTimeout(done, 1400))
          pinned = pinSecondary()
        }
        json(res, 200, { ok: true, ...result, pinned, modes: DISPLAY_MODES, layout: screenLayout() })
        return
      }
      if (method === 'POST' && route === '/screens') {
        json(res, 200, { ok: true, layout: screenLayout() })
        return
      }
      if (method === 'POST' && route === '/setup/ffmpeg') {
        if (setup.busy) {
          json(res, 200, { ok: true, already: true, setup: setup.state })
          return
        }
        // The download takes minutes on a slow line; answer now and let the panel
        // follow the phase through /status.
        void setup.install()
        json(res, 200, { ok: true, setup: setup.state })
        return
      }
      if (method === 'POST' && route === '/setup/cancel') {
        setup.cancel()
        json(res, 200, { ok: true, setup: setup.state })
        return
      }
      json(res, 404, { ok: false, error: `unknown endpoint ${method} ${route}` })
    } catch (error) {
      json(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  }

  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => {
      try {
        return webCtx.webServer.register({ kind: 'prefix', path: API_PREFIX, handler: handle })
      } catch (error) {
        // A second copy of this plugin — an older build still mounted from a
        // previous install, say — already answers this prefix. The web server
        // refuses a duplicate path, and losing the whole plugin tree because of
        // that would be worse than losing the route.
        console.error(`[dlna-miracast-tv] another instance already serves ${API_PREFIX}:`, error)
        return () => {}
      }
    }, 'dlna-miracast-tv: panel API')
    webCtx.effect(() => () => { void streamer.close() }, 'dlna-miracast-tv: relay cleanup')
  })
}