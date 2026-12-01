/**
 * Device discovery: SSDP M-SEARCH for DLNA renderers, then each device's
 * description document is read for its friendly name and AVTransport control
 * URL. No third-party dependency: dgram + fetch + a small XML reader.
 */
import dgram from 'node:dgram'
import os from 'node:os'

const SSDP_ADDRESS = '239.255.255.250'
const SSDP_PORT = 1900
const SEARCH_TARGETS = [
  'urn:schemas-upnp-org:device:MediaRenderer:1',
  'urn:schemas-upnp-org:service:AVTransport:1',
]

function searchMessage(target) {
  return Buffer.from([
    'M-SEARCH * HTTP/1.1',
    `HOST: ${SSDP_ADDRESS}:${SSDP_PORT}`,
    'MAN: "ssdp:discover"',
    'MX: 3',
    `ST: ${target}`,
    '',
    '',
  ].join('\r\n'))
}

function parseHeaderBlock(text) {
  const headers = {}
  for (const line of text.split(/\r?\n/).slice(1)) {
    const at = line.indexOf(':')
    if (at <= 0) continue
    headers[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim()
  }
  return headers
}

/**
 * SSDP sweep. Multicast is lossy — an idle Samsung answers maybe one sweep in
 * three — so the same M-SEARCH goes out several times, and once a device is
 * known it also gets a direct unicast copy, which wakes it far more reliably.
 */
export function ssdpSearch({ timeoutMs = 5200, attempts = 3, unicast = [] } = {}) {
  return new Promise((resolve) => {
    const found = new Map()
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    let settled = false
    let beat
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (beat) clearInterval(beat)
      try { socket.close() } catch { /* already closed */ }
      resolve([...found.values()])
    }
    const timer = setTimeout(finish, timeoutMs)
    socket.on('message', (message, remote) => {
      const text = message.toString('utf8')
      if (!/^HTTP\/1\.1 200/i.test(text)) return
      const headers = parseHeaderBlock(text)
      const location = headers.location
      if (!location) return
      const entry = found.get(location) ?? { location, address: remote.address, targets: [] }
      if (headers.st && !entry.targets.includes(headers.st)) entry.targets.push(headers.st)
      entry.usn = headers.usn ?? entry.usn
      entry.server = headers.server ?? entry.server
      found.set(location, entry)
    })
    socket.on('error', () => finish())
    socket.bind(() => {
      const broadcast = () => {
        for (const target of SEARCH_TARGETS) {
          try { socket.send(searchMessage(target), SSDP_PORT, SSDP_ADDRESS) } catch { /* best effort */ }
        }
        for (const address of unicast) {
          for (const target of SEARCH_TARGETS) {
            try { socket.send(searchMessage(target), SSDP_PORT, address) } catch { /* host gone */ }
          }
        }
      }
      broadcast()
      let sent = 1
      const every = Math.max(700, Math.floor(timeoutMs / (attempts + 1)))
      beat = setInterval(() => {
        if (sent >= attempts) { clearInterval(beat); beat = undefined; return }
        sent += 1
        broadcast()
      }, every)
    })
  })
}

function decodeXml(bytes) {
  const utf8 = bytes.toString('utf8')
  const declared = /<\?xml[^>]*encoding=["']([^"']+)["']/i.exec(utf8)?.[1]?.toLowerCase()
  // Plenty of TVs declare UTF-8 but send GBK; replacement characters betray it.
  if (declared && declared !== 'utf-8' && declared !== 'utf8') {
    try { return new TextDecoder(declared).decode(bytes) } catch { /* fall through */ }
  }
  if (utf8.includes('\uFFFD')) {
    for (const candidate of ['gb18030', 'gbk', 'big5']) {
      try {
        const decoded = new TextDecoder(candidate).decode(bytes)
        if (!decoded.includes('\uFFFD')) return decoded
      } catch { /* unsupported label */ }
    }
  }
  return utf8
}

function tag(xml, name) {
  const match = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml)
  if (!match) return undefined
  return match[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim()
}

function serviceBlock(xml, needle) {
  const blocks = [...xml.matchAll(/<service>([\s\S]*?)<\/service>/gi)].map(match => match[1])
  return blocks.find(block => block.includes(needle))
}

function resolveUrl(base, relative) {
  if (!relative) return undefined
  try { return new URL(relative, base).toString() } catch { return undefined }
}

function cleanName(name, fallback) {
  if (!name) return fallback
  const text = name.replace(/\s+/g, ' ').trim()
  if (!text || text.includes('\uFFFD')) return fallback
  return text
}

/** Reads one device's description document into the shape the panel uses. */
export async function describeDevice(response, { signal } = {}) {
  const res = await fetch(response.location, { signal })
  if (!res.ok) throw new Error(`description ${res.status}`)
  const xml = decodeXml(Buffer.from(await res.arrayBuffer()))
  const avTransport = serviceBlock(xml, 'AVTransport')
  const connectionManager = serviceBlock(xml, 'ConnectionManager')
  if (!avTransport) return undefined
  const host = new URL(response.location).hostname
  const model = tag(xml, 'modelName')
  const manufacturer = tag(xml, 'manufacturer')
  return {
    id: `dlna:${response.usn ?? response.location}`,
    name: cleanName(tag(xml, 'friendlyName'), `${host}`),
    model: model ? cleanName(model) : undefined,
    manufacturer: manufacturer ? cleanName(manufacturer) : undefined,
    address: host,
    location: response.location,
    controlUrl: resolveUrl(response.location, tag(avTransport, 'controlURL')),
    connectionManagerUrl: connectionManager
      ? resolveUrl(response.location, tag(connectionManager, 'controlURL'))
      : undefined,
    dlna: Boolean(tag(avTransport, 'controlURL')),
    miracast: true,
  }
}

/**
 * Every usable renderer on the local network, newest sweep first. Devices that
 * answered before but stayed quiet this time are re-probed by their description
 * URL, so a TV that is simply asleep still shows up.
 */
export async function discover({ timeoutMs = 5200, attempts = 3, known = [] } = {}) {
  const knownByLocation = new Map(known.filter(entry => entry.location).map(entry => [entry.location, entry]))
  const responses = await ssdpSearch({
    timeoutMs,
    attempts,
    unicast: [...new Set(known.map(entry => entry.address).filter(Boolean))],
  })
  const answered = new Set(responses.map(response => response.location))
  const quiet = [...knownByLocation.values()].filter(entry => !answered.has(entry.location))
  const settled = await Promise.allSettled([
    ...responses.map(response => describeDevice(response)),
    ...quiet.map(entry => describeDevice({
      location: entry.location,
      usn: entry.usn,
      address: entry.address,
    }).then((device) => (device ? { ...device, stale: true } : undefined))),
  ])
  const devices = []
  const seen = new Set()
  for (const outcome of settled) {
    if (outcome.status !== 'fulfilled' || !outcome.value) continue
    const device = outcome.value
    const key = `${device.address}:${device.name}`
    if (seen.has(key)) continue
    seen.add(key)
    devices.push(device)
  }
  return devices.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
}

/** The LAN address the TV should fetch the stream from. */
export function localAddress() {
  const candidates = []
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal) continue
      candidates.push({ name, address: entry.address })
    }
  }
  const rank = ({ name, address }) => {
    if (/^(wl|wi-?fi|wlan)/i.test(name)) return 0
    if (address.startsWith('192.168.')) return 1
    if (address.startsWith('10.')) return 2
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) return 3
    return 4
  }
  candidates.sort((a, b) => rank(a) - rank(b))
  return candidates[0]?.address
}