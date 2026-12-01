/**
 * The native route: Windows' own wireless display (Miracast).
 *
 * Windows exposes no API that lets another process open a display session, so
 * this module does what a program reasonably can: report whether the machine
 * supports it, put the system's cast surface in front of the user, then notice
 * when a session has actually started.
 *
 * The tiny PowerShell helper next door owns the Win32 calls; keeping it in a
 * file avoids quoting a C# blob through a command line.
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HELPER = fileURLToPath(new URL('./cast-panel.ps1', import.meta.url))

let cachedSupport
let baselineMonitors

/** netsh answers in the console code page, so fall back to GB18030 on mojibake. */
function decode(buffer) {
  if (!buffer || buffer.length === 0) return ''
  const utf8 = buffer.toString('utf8')
  if (!utf8.includes('\uFFFD')) return utf8
  try { return new TextDecoder('gb18030').decode(buffer) } catch { return utf8 }
}

function run(command, args, timeout = 12000) {
  const result = spawnSync(command, args, { timeout, windowsHide: true })
  return {
    ok: result.status === 0,
    stdout: decode(result.stdout).trim(),
    stderr: decode(result.stderr).trim(),
  }
}

function helper(action, timeout = 15000, extra = []) {
  return run('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', HELPER, '-Action', action,
    ...extra,
  ], timeout)
}

/** The capability line, in either the English or the Chinese netsh wording. */
const SUPPORT_LINE = /(?:Wireless Display Supported|支持的无线显示器|无线显示支持)\s*[:：]\s*(.+)/i
const AFFIRMATIVE = /^(?:yes|是)\b|\(\s*(?:graphics|图形)[^)]*(?:yes|是)/i
const GRAPHICS = /(?:Graphics Driver|图形驱动程序)\s*[:：]\s*(Yes|No|是|否)/i
const WIFI = /(?:Wi-?Fi Driver|WLAN 驱动程序)\s*[:：]\s*(Yes|No|是|否)/i
const yesNo = value => (value === undefined ? undefined : /^(?:yes|是)$/i.test(value))

/** Reads the wireless display capability out of the WLAN driver report. */
export function miracastSupport() {
  if (cachedSupport !== undefined) return cachedSupport
  const report = run('netsh', ['wlan', 'show', 'driver'])
  const line = SUPPORT_LINE.exec(report.stdout)
  if (!line) {
    cachedSupport = {
      supported: false,
      detail: report.ok ? 'driver report unreadable' : (report.stderr || 'netsh unavailable'),
    }
    return cachedSupport
  }
  const value = line[1].trim()
  cachedSupport = {
    supported: AFFIRMATIVE.test(value),
    detail: value,
    graphics: yesNo(GRAPHICS.exec(report.stdout)?.[1]),
    wifi: yesNo(WIFI.exec(report.stdout)?.[1]),
  }
  return cachedSupport
}

/**
 * The shell's quick-settings surface (which carries 投射/cast in Windows 11).
 * Match the window class only — a browser tab titled "Screen Cast" must never
 * count as the panel, or Win+K would toggle it shut instead of opening it.
 */
const CAST_SURFACE_CLASS = /^(?:ControlCenterWindow|Xaml_WindowedPopupClass)$/i

function isCastSurface(line) {
  const windowClass = String(line ?? '').split('|')[0].trim()
  return CAST_SURFACE_CLASS.test(windowClass)
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Sends Win+K and waits for the cast surface to appear, so the panel reports
 * what really happened instead of "the command exited 0".
 */
export async function openCastPanel() {
  const support = miracastSupport()
  if (!support.supported) return { opened: false, surface: null, support }

  rememberBaseline()
  // Win+K toggles the surface, so never press it when it is already in front.
  const current = helper('foreground', 10000)
  if (current.ok && isCastSurface(current.stdout)) {
    return { opened: true, surface: current.stdout, support, alreadyOpen: true }
  }

  const opened = helper('open', 20000)
  if (!opened.ok) {
    return { opened: false, surface: null, support, error: opened.stderr.slice(0, 200) }
  }
  if (isCastSurface(opened.stdout)) {
    return { opened: true, surface: opened.stdout, support }
  }
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await sleep(300)
    const surface = helper('foreground', 10000)
    if (surface.ok && isCastSurface(surface.stdout)) {
      return { opened: true, surface: surface.stdout, support }
    }
  }
  return { opened: false, surface: null, support, error: 'the shell never showed the cast surface' }
}

/** Display count plus the Wi-Fi Direct link, which is what a session actually creates. */
function sessionProbe() {
  const probe = helper('session', 15000)
  if (!probe.ok) return undefined
  try {
    const data = JSON.parse(probe.stdout)
    return {
      monitors: Number.isFinite(data.monitors) ? data.monitors : undefined,
      p2p: typeof data.p2p === 'string' ? data.p2p : undefined,
      p2pSpeed: typeof data.p2pSpeed === 'string' ? data.p2pSpeed : '',
      displays: Array.isArray(data.displays) ? data.displays : [],
    }
  } catch {
    return undefined
  }
}

function monitorCount() {
  return sessionProbe()?.monitors
}

function rememberBaseline() {
  if (baselineMonitors === undefined) baselineMonitors = monitorCount()
  return baselineMonitors
}

/**
 * True while the machine holds a Wi-Fi Direct link to the sink — the one signal
 * the OS keeps that also survives an encoder restart. An extra display is the
 * fallback for machines where the adapter is named differently.
 */
export function castSession() {
  const baseline = rememberBaseline()
  const probe = sessionProbe()
  if (!probe) return { active: false, monitors: undefined, baseline, known: false, p2p: undefined }
  const { monitors, p2p } = probe
  const active = p2p === 'Up' || (baseline !== undefined && monitors !== undefined && monitors > baseline)
  const p2pMbps = Number.parseFloat(probe.p2pSpeed)
  return {
    active,
    p2p,
    p2pMbps: Number.isFinite(p2pMbps) ? p2pMbps : undefined,
    monitors,
    baseline,
    known: monitors !== undefined,
    displays: probe.displays,
  }
}

/**
 * The band and rate of the ordinary Wi-Fi link. Wireless display runs over the
 * same radio, so a 2.4 GHz association caps the mirror's throughput and shows up
 * as lag — worth surfacing instead of guessing.
 */
export function wlanInfo() {
  const report = run('netsh', ['wlan', 'show', 'interfaces'])
  const text = report.stdout
  // "Rssi" stays ASCII on a localized Windows while "Signal" and "Channel" are
  // translated, so anchor on what survives translation and derive the band from
  // the channel number instead of its label.
  const rssi = /Rssi\s*[:：]\s*(-?\d+)/i.exec(text)
  const signal = /(?:Signal|信号)\s*[:：]\s*(\d+)\s*%/i.exec(text)
  const channel = /(?:Channel|信道|通道)\s*[:：]\s*(\d+)/i.exec(text)
  const rate = /(?:Transmit rate|传输速率)[^:：]*[:：]\s*(\d+)/i.exec(text)
  const channelNumber = channel ? Number(channel[1]) : undefined
  const band = channelNumber === undefined ? undefined : channelNumber <= 14 ? '2.4 GHz' : '5 GHz'
  const rssiDb = rssi
    ? Number(rssi[1])
    : signal
      ? Math.round(Number(signal[1]) / 2 - 100)
      : undefined
  return {
    band,
    channel: channelNumber,
    rssiDb,
    txMbps: rate === undefined ? undefined : Number(rate[1]),
  }
}

export function resetBaseline() {
  baselineMonitors = undefined
}

/**
 * In extend mode the sink is driven at its own native mode; a laptop panel at a
 * different size leaves the TV black even though the link is up. Pin the extra
 * display to 1920x1080, which is what these panels advertise.
 */
export function pinSecondary({ width = 1920, height = 1080 } = {}) {
  const result = helper('fixsecondary', 20000, ['-Width', String(width), '-Height', String(height)])
  const detail = `${result.stdout}${result.stderr}`.trim()
  return { ok: /^ok\b/.test(result.stdout), detail }
}

/**
 * Desktop geometry, so the panel can tell the user where the TV sits and how
 * big it is. Read-only: nothing here changes a display mode.
 */
export function screenLayout() {
  const probe = helper('screens', 15000)
  if (!probe.ok) return undefined
  try {
    const data = JSON.parse(probe.stdout)
    const screens = Array.isArray(data.screens) ? data.screens : []
    return {
      count: Number.isFinite(data.count) ? data.count : screens.length,
      screens: screens.map(screen => ({
        name: String(screen.name ?? ''),
        x: Number(screen.x) || 0,
        y: Number(screen.y) || 0,
        width: Number(screen.width) || 0,
        height: Number(screen.height) || 0,
        primary: Boolean(screen.primary),
      })),
    }
  } catch {
    return undefined
  }
}