/**
 * First-run setup of the FFmpeg binary.
 *
 * A store install cannot ship 165 MB of encoder inside the package, so the
 * plugin downloads one static build the first time a DLNA cast needs it,
 * into its own bin/ffmpeg folder. Nothing is installed system-wide and PATH
 * is untouched; SCREEN_CAST_FFMPEG still overrides everything.
 *
 * SCREEN_CAST_FFMPEG_URL points the download at a mirror when GitHub is slow.
 */
import { createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { copyFile, mkdir } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

import { resetCaptureProbe } from './ffmpeg.js'

/** The static Windows build the plugin asks for on first use (GPL, ~196 MB). */
export const FFMPEG_ZIP_URL = process.env.SCREEN_CAST_FFMPEG_URL
  ?? 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip'

/** Rough size of that archive, for the sentence the panel shows before it starts. */
export const FFMPEG_ZIP_BYTES = 196 * 1024 * 1024

export class FfmpegSetup {
  /**
   * @param {object} options
   * @param {string} options.root - plugin root; the binary lands in `<root>/bin/ffmpeg/ffmpeg.exe`.
   */
  constructor({ root }) {
    this.root = root
    this.state = { phase: 'idle', received: 0, total: 0, error: undefined }
    this.controller = undefined
  }

  /** True while a download or extraction is in progress. */
  get busy() {
    return this.state.phase === 'downloading' || this.state.phase === 'extracting'
  }

  /** Where the binary is expected to end up. */
  get destination() {
    return join(this.root, 'bin', 'ffmpeg', 'ffmpeg.exe')
  }

  /**
   * Download and unpack FFmpeg once. Resolves to the same state the panel sees;
   * never throws, so the route can always answer with a progress or error phase.
   * @returns {Promise<object>} the setup state after the attempt.
   */
  async install() {
    if (this.busy) return this.state
    if (process.platform !== 'win32') {
      this.state = { phase: 'error', received: 0, total: 0, error: 'this plugin captures the screen with Windows APIs only' }
      return this.state
    }
    this.controller = new AbortController()
    this.state = { phase: 'downloading', received: 0, total: FFMPEG_ZIP_BYTES, error: undefined }
    const work = join(this.root, 'bin', '.setup')
    const zipPath = join(work, 'ffmpeg.zip')
    const unpacked = join(work, 'unpacked')
    try {
      rmSync(work, { recursive: true, force: true })
      mkdirSync(work, { recursive: true })
      await this.#download(zipPath)
      this.state = { phase: 'extracting', received: this.state.received, total: this.state.total, error: undefined }
      const binary = this.#unpack(zipPath, unpacked)
      await mkdir(join(this.root, 'bin', 'ffmpeg'), { recursive: true })
      await copyFile(binary, this.destination)
      // ffmpegPath() remembers whether DXGI capture worked, and that answer was
      // "no" while there was no binary at all.
      resetCaptureProbe()
      const probe = spawnSync(this.destination, ['-hide_banner', '-version'], { encoding: 'utf8', timeout: 20000 })
      if (probe.status !== 0) throw new Error(`the downloaded ffmpeg does not run: ${(probe.stderr ?? '').split('\n')[0]}`)
      this.state = { phase: 'done', received: this.state.received, total: this.state.total, error: undefined }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.state = {
        phase: this.controller.signal.aborted ? 'idle' : 'error',
        received: this.state.received,
        total: this.state.total,
        error: this.controller.signal.aborted ? undefined : message,
      }
    } finally {
      rmSync(work, { recursive: true, force: true })
      this.controller = undefined
    }
    return this.state
  }

  /** Stop an in-flight download; the panel goes back to idle. */
  cancel() {
    this.controller?.abort()
  }

  async #download(zipPath) {
    const response = await fetch(FFMPEG_ZIP_URL, { redirect: 'follow', signal: this.controller.signal })
    if (!response.ok || !response.body) throw new Error(`the ffmpeg download failed with HTTP ${response.status}`)
    const total = Number(response.headers.get('content-length') ?? 0) || FFMPEG_ZIP_BYTES
    this.state.total = total
    const file = createWriteStream(zipPath)
    let received = 0
    let written = 0
    for await (const chunk of response.body) {
      received += chunk.length
      if (!file.write(chunk)) await new Promise(done => file.once('drain', done))
      written = received
      // The panel polls /status, so a coarse update per megabyte is plenty and
      // keeps this loop cheap on a 196 MB body.
      if (received - this.state.received > 1024 * 1024) this.state.received = received
    }
    await new Promise((done, fail) => file.end(err => (err ? fail(err) : done())))
    this.state.received = written
    if (written < 1024 * 1024) throw new Error('the ffmpeg download returned almost nothing')
  }

  #unpack(zipPath, unpacked) {
    mkdirSync(unpacked, { recursive: true })
    // Windows ships bsdtar, which reads zip without touching PowerShell.
    const tar = spawnSync('tar', ['-xf', zipPath, '-C', unpacked], { encoding: 'utf8', timeout: 10 * 60 * 1000 })
    if (tar.status !== 0) {
      throw new Error(`could not unpack the ffmpeg archive: ${(tar.stderr ?? '').trim().split('\n')[0] || `tar exited with ${tar.status}`}`)
    }
    const found = findExecutable(unpacked)
    if (!found) throw new Error('the ffmpeg archive did not contain ffmpeg.exe')
    return found
  }
}

function findExecutable(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isFile() && entry.name === 'ffmpeg.exe') return path
    if (entry.isDirectory()) {
      const nested = findExecutable(path)
      if (nested) return nested
    }
  }
  return undefined
}

/** True when a usable binary is already present. */
export function ffmpegInstalled(root) {
  return existsSync(join(root, 'bin', 'ffmpeg', 'ffmpeg.exe')) || existsSync(join(root, 'bin', 'ffmpeg.exe'))
}

/** Bytes on disk, so the panel can say whether the one-time download happened. */
export function ffmpegSize(root) {
  const path = join(root, 'bin', 'ffmpeg', 'ffmpeg.exe')
  try {
    return statSync(path).size
  } catch {
    return 0
  }
}