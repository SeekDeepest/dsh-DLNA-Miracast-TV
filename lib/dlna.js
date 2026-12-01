/**
 * The slice of DLNA/UPnP-AV a sender needs: hand the renderer a URL, press
 * play, ask what it is doing, stop it. SOAP is small enough to build by hand.
 */
const AV_TRANSPORT = 'urn:schemas-upnp-org:service:AVTransport:1'

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function firstUpnpError(xml) {
  const match = /<errorDescription[^>]*>([\s\S]*?)<\/errorDescription>/i.exec(xml)
  if (match) return match[1].trim()
  const code = /<errorCode[^>]*>(\d+)<\/errorCode>/i.exec(xml)
  return code ? `UPnP error ${code[1]}` : ''
}

/** One AVTransport action; resolves with the raw SOAP body. */
export async function invoke(controlUrl, action, args = {}, { timeoutMs = 10000 } = {}) {
  const fields = Object.entries(args)
    .map(([key, value]) => `<${key}>${escapeXml(value)}</${key}>`)
    .join('')
  const body = '<?xml version="1.0" encoding="utf-8"?>'
    + '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"'
    + ' s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">'
    + `<s:Body><u:${action} xmlns:u="${AV_TRANSPORT}">${fields}</u:${action}></s:Body>`
    + '</s:Envelope>'
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(controlUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset="utf-8"',
        SOAPACTION: `"${AV_TRANSPORT}#${action}"`,
      },
      body,
      signal: controller.signal,
    })
    const text = await res.text()
    if (!res.ok) {
      const detail = firstUpnpError(text)
      throw new Error(`${action} failed (HTTP ${res.status})${detail ? `: ${detail}` : ''}`)
    }
    return text
  } catch (error) {
    // A sink that is still busy mirroring this PC stops answering control
    // requests; without this the panel just showed "This operation was aborted".
    if (error?.name === 'AbortError') {
      throw new Error(`the TV did not answer ${action} within ${Math.round(timeoutMs / 1000)}s — it may still be leaving a mirroring session, try again in a few seconds`)
    }
    // A powered-off TV on the same subnet usually refuses the socket.
    if (error?.name === 'TypeError' && /fetch failed/i.test(error.message)) {
      const cause = error.cause?.code ?? error.cause?.message ?? 'unreachable'
      throw new Error(`the TV could not be reached (${cause}) — check that it is on and on the same Wi-Fi`)
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export function buildMetadata({ title, uri, mime = 'video/mp2t' }) {
  return '<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/"'
    + ' xmlns:dc="http://purl.org/dc/elements/1.1/"'
    + ' xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">'
    + '<item id="1" parentID="0" restricted="1">'
    + `<dc:title>${escapeXml(title)}</dc:title>`
    + '<upnp:class>object.item.videoItem</upnp:class>'
    + `<res protocolInfo="http-get:*:${mime}:*">${escapeXml(uri)}</res>`
    + '</item></DIDL-Lite>'
}

/** Point the renderer at `uri`; the caller presses play afterwards. */
export async function setUri(device, uri, { title = 'Screen Cast', mime = 'video/mp2t' } = {}) {
  return invoke(device.controlUrl, 'SetAVTransportURI', {
    InstanceID: 0,
    CurrentURI: uri,
    CurrentURIMetaData: buildMetadata({ title, uri, mime }),
  })
}

export async function play(device) {
  return invoke(device.controlUrl, 'Play', { InstanceID: 0, Speed: '1' })
}

export async function stop(device) {
  return invoke(device.controlUrl, 'Stop', { InstanceID: 0 })
}

export async function transportState(device) {
  const xml = await invoke(device.controlUrl, 'GetTransportInfo', { InstanceID: 0 })
  const match = /<CurrentTransportState[^>]*>([\s\S]*?)<\/CurrentTransportState>/i.exec(xml)
  return match ? match[1].trim() : 'UNKNOWN'
}