/**
 * FFmpeg location, device enumeration and the capture/encode argument list.
 * The binary is looked up in the plugin's own bin directory first, so the
 * profile keeps working without a system-wide install.
 */
import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const pluginRoot = dirname(dirname(fileURLToPath(import.meta.url)))

export const QUALITIES = {
  '1080p25': { label: '1080p25', scale: '1920:-2', fps: 25, bitrate: '4500k' },
  '720p30': { label: '720p30', scale: '1280:-2', fps: 30, bitrate: '2500k' },
  // For a TV that pulls the stream over congested 2.4 GHz Wi-Fi: ~1.2 Mbps fits
  // where 2.5 Mbps does not, and text stays readable at 720p.
  '720p15': { label: '720p15', scale: '1280:-2', fps: 15, bitrate: '1200k', encode: 'veryfast' },
  // Same job, one step up: 25 fps reads much better on motion while staying
  // under the ~2.8 Mbps this class of link actually delivers.
  '720p25': { label: '720p25', scale: '1280:-2', fps: 25, bitrate: '2000k', encode: 'veryfast' },
}

let ddagrabKnown

/**
 * Forget the DXGI probe result. First-run setup calls this after it installs a
 * binary, because the cached answer came from a machine that had no ffmpeg.
 */
export function resetCaptureProbe() {
  ddagrabKnown = undefined
}

/**
 * True when this ffmpeg build can capture through DXGI desktop duplication.
 * Probed once with a single frame; gdigrab remains the fallback.
 */
export function ddagrabSupported(binary = ffmpegPath()) {
  if (ddagrabKnown !== undefined) return ddagrabKnown
  if (!binary) return (ddagrabKnown = false)
  const probe = spawnSync(binary, [
    '-hide_banner', '-loglevel', 'error', '-nostdin',
    '-f', 'lavfi', '-i', 'ddagrab=framerate=1',
    '-frames:v', '1', '-f', 'null', '-',
  ], { encoding: 'utf8', timeout: 20000 })
  ddagrabKnown = probe.status === 0
  return ddagrabKnown
}

/** Absolute path of the ffmpeg executable, or undefined when there is none. */
export function ffmpegPath() {
  const candidates = [
    process.env.SCREEN_CAST_FFMPEG,
    join(pluginRoot, 'bin', 'ffmpeg', 'ffmpeg.exe'),
    join(pluginRoot, 'bin', 'ffmpeg.exe'),
  ]
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate
  }
  const fromPath = (process.env.PATH ?? '')
    .split(';')
    .map(entry => join(entry, 'ffmpeg.exe'))
    .find(candidate => existsSync(candidate))
  return fromPath
}

/** Recording devices whose name looks like a system-sound loopback. */
export function pickAudioDevice(names) {
  const preferred = [
    /立体声混音/i, /stereo mix/i, /what u hear/i, /wave out mix/i,
    /virtual-audio-capturer/i, /loopback/i, /cable output/i,
  ]
  for (const pattern of preferred) {
    const hit = names.find(name => pattern.test(name))
    if (hit) return hit
  }
  return undefined
}

export function parseDshowDevices(stderr) {
  const names = []
  let sectionIsAudio = false
  for (const line of stderr.split(/\r?\n/)) {
    if (/DirectShow (audio|video) devices/i.test(line)) {
      sectionIsAudio = /audio/i.test(line)
      continue
    }
    const match = /"([^"]+)"/.exec(line)
    if (match && sectionIsAudio) names.push(match[1])
  }
  return names
}

/**
 * Capture desktop with gdigrab and encode straight to MPEG-TS on stdout.
 * GOP is pinned to one second so the TV can start decoding quickly.
 *
 * An AAC track is always present, even with sound off: Samsung TVs answer a
 * video-only transport stream with "unsupported audio data" and refuse to play,
 * so silence is cheaper than a broken session.
 */
export function captureArgs({ quality = '1080p25', audioDevice, audio = false, capture = 'ddagrab', container = 'ts' } = {}) {
  const preset = QUALITIES[quality] ?? QUALITIES['1080p25']
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin']
  // ddagrab (DXGI desktop duplication) keeps a full 25 fps at 2560x1440 where
  // gdigrab silently drops to ~18 fps and the picture looks both soft and jerky.
  if (capture === 'ddagrab') {
    args.push('-f', 'lavfi', '-i', `ddagrab=framerate=${preset.fps}`)
  } else {
    args.push('-f', 'gdigrab', '-framerate', String(preset.fps), '-draw_mouse', '1', '-i', 'desktop')
  }
  const useMicrophone = Boolean(audio && audioDevice)
  if (useMicrophone) {
    args.push('-f', 'dshow', '-audio_buffer_size', '50', '-i', `audio=${audioDevice}`)
  } else {
    args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000')
  }
  // Lanczos keeps more of the glyph edges than the default bicubic when a
  // 2560x1440 desktop is squeezed into 720p.
  const filters = [
    capture === 'ddagrab' ? 'hwdownload,format=bgra' : null,
    `scale=${preset.scale}:flags=lanczos`,
    'format=yuv420p',
  ].filter(Boolean).join(',')
  args.push(
    '-vf', filters,
    '-c:v', 'libx264',
    // ultrafast+zerolatency throws away compression; a TV pulls over a slow
    // Wi-Fi link and buffers anyway, so a slower preset buys sharpness for
    // free at the same bitrate.
    '-preset', preset.encode ?? 'ultrafast',
    ...(preset.encode ? [] : ['-tune', 'zerolatency']),
    '-g', String(preset.fps),
    '-keyint_min', String(preset.fps),
    '-sc_threshold', '0',
    '-b:v', preset.bitrate,
    '-maxrate', preset.bitrate,
    '-bufsize', `${parseInt(preset.bitrate, 10) * 2}k`,
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac',
    '-b:a', useMicrophone ? '128k' : '96k',
    '-ar', '48000',
    '-ac', '2',
  )
  if (useMicrophone) args.push('-af', 'aresample=async=1')
  if (container === 'mp4') {
    // Coocaa / bilibili renderers read MPEG-TS for a few hundred milliseconds
    // and hang up; they stream a fragmented MP4 happily. One-second fragments
    // keep a live feed seekable enough for their "bytes=0-625000" probes.
    args.push(
      '-f', 'mp4',
      '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
      '-frag_duration', '1000000',
      'pipe:1',
    )
    return args
  }
  args.push('-f', 'mpegts', '-muxdelay', '0', '-muxpreload', '0', '-flush_packets', '1', 'pipe:1')
  return args
}

/** A short, readable reason from ffmpeg's stderr tail. */
export function readFailure(stderr) {
  const lines = stderr.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const interesting = lines.filter(line => !/^\[(info|warning)\]|configuration:/i.test(line))
  return (interesting.at(-1) ?? lines.at(-1) ?? 'ffmpeg exited unexpectedly').slice(0, 300)
}