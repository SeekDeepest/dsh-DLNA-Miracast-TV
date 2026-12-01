/**
 * Projection mode of the extra display.
 *
 * A fresh Miracast session arrives as an extended desktop, which looks like an
 * empty screen on the TV, so the panel switches it to duplicate by default and
 * lets the user go back to extend.
 */
import { spawnSync } from 'node:child_process'

const MODES = {
  clone: '/clone',
  extend: '/extend',
  internal: '/internal',
  external: '/external',
}

export const DISPLAY_MODES = Object.keys(MODES)

export function setDisplayMode(mode) {
  const flag = MODES[mode]
  if (!flag) throw new Error(`unknown display mode: ${mode}`)
  const root = process.env.SystemRoot ?? 'C:\\Windows'
  const result = spawnSync(`${root}\\System32\\DisplaySwitch.exe`, [flag], {
    windowsHide: true,
    timeout: 8000,
  })
  if (result.error) throw result.error
  return { mode, ok: result.status === 0 }
}