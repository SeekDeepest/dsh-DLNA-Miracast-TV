/**
 * Client half of the Screen Cast bundle: the sidebar launcher and the panel.
 *
 * No build step — this module registers itself into the harness's module table
 * and asks the Host half for everything it cannot do from a page.
 */
window.__ModuleLoader__.load({
  id: 'dsh-dlna-miracast-tv',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'dlna-miracast-tv'
    const PANEL_ID = 'dlna-miracast-tv'
    const API = '/dlna-miracast-tv/api'

    const zh = {
      panel: '屏幕投屏',
      title: '屏幕投屏',
      subtitle: '把这块屏幕投到同一 Wi-Fi 下的电视。',
      devices: '目标设备',
      rescan: '重新扫描',
      scanNow: '扫描',
      stale: '上次扫到 · 可能已休眠',
      scanHint: '多扫几次：电视休眠时常漏答搜索包，插件也会记着上次找到的设备。',
      scanning: '正在搜索局域网里的电视…',
      noDevices: '没有找到投屏设备。确认电视和这台电脑连在同一个 Wi-Fi，然后重新扫描。',
      transport: '投屏方式',
      byMiracast: '系统投屏（Miracast）',
      byDlna: 'DLNA 直连',
      miracastHint: '画质与延迟最好，声音同步。Windows 不开放程序发起投屏，点开始后会打开系统面板，请在其中选择电视。',
      dlnaHint: '自动出画面，延迟约 3–6 秒。需要电视支持 DLNA。',
      quality: '画质',
      audio: '同时投声音',
      start: '开始投屏',
      stop: '停止投屏',
      starting: '正在连接…',
      scanningShort: '搜索中…',
      idle: '未投屏',
      connecting: '正在连接电视…',
      casting: '正在投屏',
      guided: '快速设置已打开 —— 点「投射」，再选电视',
      miracastSteps: '电视端先切到「屏幕镜像 / Screen Mirroring」。面板已经打开，点「投射」并选择电视即可；连上后面板会自动变成「正在投屏」。',
      stopNote: '已把无线显示从桌面摘掉（电视那头会退出投屏）。若电视上仍留着画面，在快速设置里点一次「断开」即可。',
      reconnect: '重新连接',
      reconnectNote: '旧会话已断开，投射面板已重新打开，在里面选电视即可。',
      mirror: '复制屏幕',
      extend: '扩展屏幕',
      extendHint: '电视是第二块屏（{size}，在{side}）：窗口要拖过去才会出现在电视上，电视上没有任务栏。',
      extendFallback: '扩展模式：窗口拖到电视那一侧才会出现在电视上，电视上没有任务栏。',
      extendPinFailed: '扩展屏没能切到 1080p（{detail}），电视可能仍是黑的；再点一次「扩展屏幕」试试。',
      linkSlow: '无线直连只有 {speed} Mbps，电脑这边 Wi-Fi 在 {band}、信号 {rssi} dBm —— 镜像和它共用一块无线网卡，这个链路撑不住 1080p 实时画面，就会卡和延迟。把电脑连到路由器的 5GHz 频段（或靠近路由器）再试。',
      tvBusy: '电视没回应控制请求：它可能刚退出投屏还在忙。等几秒再点一次「开始投屏」即可（插件已自动重试一次）。',
      sideRight: '右侧', sideLeft: '左侧', sideAbove: '上方', sideBelow: '下方',
      error: '出错了',
      picked: '已选择',
      ffmpegMissing: '缺少 FFmpeg：把 ffmpeg.exe 放到插件目录 bin/ffmpeg 下，或设置环境变量 SCREEN_CAST_FFMPEG。',
      setupTitle: '首次使用：下载 FFmpeg',
      setupBody: 'DLNA 直连要一个编码器。点一下会让插件自己下一个静态构建（约 196 MB，GPL），只放在插件自己的目录里，不装到系统、不改 PATH，下完就不用再管。',
      setupDownload: '下载 FFmpeg',
      setupRetry: '重新下载',
      setupCancel: '取消下载',
      setupDownloading: '正在下载 {percent}%（{got} / {total}）',
      setupExtracting: '正在解压…',
      setupFailed: '下载失败：{error}',
      setupMirrorOnly: '只用「系统投屏（Miracast）」不需要 FFmpeg，可以直接开始投屏。',
      miracastMissing: '这台电脑的无线网卡或显卡不支持系统投屏，请改用 DLNA 直连。',
      viewers: '电视已连接',
      waiting: '等待电视连接流…',
      openPanel: '打开系统投屏面板',
    }
    const en = {
      panel: 'Screen Cast',
      title: 'Screen Cast',
      subtitle: 'Send this screen to a TV on the same Wi-Fi.',
      devices: 'Target device',
      rescan: 'Scan again',
      scanNow: 'Scan',
      stale: 'seen before · maybe asleep',
      scanHint: 'Scan a few times: a sleeping TV often misses the search packet, and the panel keeps what it saw last.',
      scanning: 'Looking for TVs on this network…',
      noDevices: 'No cast target found. Check that the TV and this computer share one Wi-Fi, then scan again.',
      transport: 'Method',
      byMiracast: 'System cast (Miracast)',
      byDlna: 'DLNA direct',
      miracastHint: 'Best quality and latency, with sound. Windows does not let programs start a session, so this opens the system cast panel — pick the TV there.',
      dlnaHint: 'Starts automatically, about 3–6 s behind. The TV must support DLNA.',
      quality: 'Quality',
      audio: 'Include system sound',
      start: 'Start casting',
      stop: 'Stop casting',
      starting: 'Connecting…',
      scanningShort: 'Scanning…',
      idle: 'Not casting',
      connecting: 'Connecting to the TV…',
      casting: 'Casting',
      guided: 'Quick settings is open — click Cast, then the TV',
      miracastSteps: 'Switch the TV to Screen Mirroring first. Then click Cast in the panel that just opened and pick the TV; the panel turns to "Casting" on its own once the display attaches.',
      stopNote: 'The wireless display was detached from this desktop. If the TV still shows a frozen picture, hit Disconnect once in quick settings.',
      reconnect: 'Reconnect',
      reconnectNote: 'The old session is gone and the cast panel is open again — pick the TV there.',
      mirror: 'Mirror',
      extend: 'Extend',
      extendHint: 'The TV is a second screen ({size}, on the {side}): drag a window over to see it there — the TV has no taskbar.',
      extendFallback: 'Extend mode: drag a window to the TV side to see it there — the TV has no taskbar.',
      extendPinFailed: 'Could not set the extra display to 1080p ({detail}), so the TV may stay black; press Extend once more.',
      linkSlow: 'The wireless-direct link is only {speed} Mbps while the laptop Wi-Fi sits on {band} at {rssi} dBm — mirroring shares that one radio, so 1080p video cannot keep up and you get lag. Join the router 5 GHz band (or move closer) and try again.',
      tvBusy: 'The TV did not answer the control request — it is probably still busy leaving a mirroring session. Wait a few seconds and press Start again (one retry is already automatic).',
      sideRight: 'right', sideLeft: 'left', sideAbove: 'top', sideBelow: 'bottom',
      error: 'Something went wrong',
      picked: 'Selected',
      ffmpegMissing: 'FFmpeg is missing: put ffmpeg.exe in the plugin bin/ffmpeg folder, or set SCREEN_CAST_FFMPEG.',
      setupTitle: 'First run: download FFmpeg',
      setupBody: 'DLNA needs an encoder. One click fetches a static build (about 196 MB, GPL) into the plugin folder only — nothing is installed system-wide and PATH is untouched. It is a one-time download.',
      setupDownload: 'Download FFmpeg',
      setupRetry: 'Download again',
      setupCancel: 'Cancel download',
      setupDownloading: 'Downloading {percent}% ({got} / {total})',
      setupExtracting: 'Unpacking…',
      setupFailed: 'Download failed: {error}',
      setupMirrorOnly: 'System cast (Miracast) needs no FFmpeg, so you can start casting right away.',
      miracastMissing: 'This machine cannot cast natively; use DLNA instead.',
      viewers: 'TV connected',
      waiting: 'Waiting for the TV to open the stream…',
      openPanel: 'Open the system cast panel',
    }

    const isZh = /^zh/i.test(navigator.language ?? '')
    const fallback = key => (isZh ? zh : en)[key] ?? key
    let t = fallback

    // Server errors arrive in English from the transport layer; the one users
    // actually hit (a sink that is still busy) reads better in their language.
    function friendlyError(text) {
      if (/did not answer/i.test(text ?? '')) return t('tvBusy')
      return text ?? t('error')
    }

    const styles = `
    .sc-page{height:100%;overflow:auto;box-sizing:border-box;padding:26px 30px 44px;
      font-family:var(--dsw-font-family);color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base)}
    .sc-wrap{max-width:760px;margin:0 auto;display:flex;flex-direction:column;gap:18px}
    .sc-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
    .sc-title{margin:0;font-size:20px;font-weight:600;letter-spacing:.01em}
    .sc-sub{margin:6px 0 0;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
    .sc-card{border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg);
      background:var(--dsw-alias-bg-layer-1);padding:14px 16px}
    .sc-sect{display:flex;flex-direction:column;gap:10px}
    .sc-sect-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
    .sc-btn-sm{padding:4px 9px;font-size:12px}
    .sc-label{font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;
      color:var(--dsw-alias-label-caption)}
    .sc-btn{appearance:none;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);
      background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;
      padding:7px 13px;cursor:pointer;transition:background .12s ease}
    .sc-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
    .sc-btn:disabled{opacity:.45;cursor:default}
    .sc-btn-primary{background:var(--dsw-alias-button-primary-fill);border-color:transparent;
      color:var(--dsw-alias-label-primary-foreground);font-weight:600;padding:9px 20px}
    .sc-btn-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}
    .sc-list{display:flex;flex-direction:column;gap:8px}
    .sc-dev{display:flex;align-items:center;gap:12px;width:100%;text-align:left;font:inherit;
      border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);
      background:transparent;color:inherit;padding:11px 13px;cursor:pointer}
    .sc-dev:hover{background:var(--dsw-alias-interactive-bg-hover)}
    .sc-dev[data-on="1"]{border-color:var(--dsw-alias-brand-primary);
      background:var(--dsw-alias-interactive-bg-active)}
    .sc-dot{width:8px;height:8px;border-radius:50%;flex:none;background:var(--dsw-alias-state-idle-primary)}
    .sc-dev[data-on="1"] .sc-dot{background:var(--dsw-alias-state-success-primary)}
    .sc-dev-main{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
    .sc-dev[data-stale="1"]{opacity:.7}
    .sc-dev[data-stale="1"] .sc-dot{background:var(--dsw-alias-state-warn-primary)}
    .sc-empty{display:flex;flex-direction:column;gap:10px;align-items:flex-start}
    .sc-setup-run,.sc-setup-idle{display:flex;flex-direction:column;gap:10px;align-items:flex-start;margin-top:10px}
    .sc-bar{width:100%;height:6px;border-radius:99px;background:var(--dsw-alias-interactive-bg-hover);overflow:hidden}
    .sc-bar-fill{height:100%;border-radius:99px;background:var(--dsw-alias-brand-primary);transition:width .4s ease}
    .sc-dev-name{font-size:14px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .sc-dev-meta{font-size:12px;color:var(--dsw-alias-label-tertiary);overflow:hidden;
      text-overflow:ellipsis;white-space:nowrap}
    .sc-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
    .sc-opt{display:flex;align-items:center;gap:7px;font-size:13px;cursor:pointer}
    .sc-opt input{accent-color:var(--dsw-alias-brand-primary);cursor:pointer;margin:0}
    .sc-hint{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-tertiary);margin:0}
    .sc-select{font:inherit;font-size:13px;padding:6px 9px;border-radius:var(--dsw-radius-md);
      border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);
      color:var(--dsw-alias-label-primary);cursor:pointer}
    .sc-note{display:flex;gap:9px;align-items:flex-start;font-size:12.5px;line-height:1.55;
      border-radius:var(--dsw-radius-md);padding:10px 12px}
    .sc-note[data-kind="error"]{color:var(--dsw-alias-label-error);
      background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-state-error-primary)}
    .sc-note[data-kind="info"]{color:var(--dsw-alias-label-secondary);
      background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2)}
    .sc-state{display:flex;align-items:center;gap:10px;font-size:13px;min-height:20px}
    .sc-pulse{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-success-primary);
      animation:sc-pulse 1.6s ease-in-out infinite}
    @keyframes sc-pulse{0%,100%{opacity:1}50%{opacity:.28}}
    .sc-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
    .sc-foot{font-size:11.5px;color:var(--dsw-alias-label-dimmed);line-height:1.6}
    `

    async function api(path, init) {
      const response = await fetch(`${API}${path}`, {
        ...init,
        headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      })
      try {
        return await response.json()
      } catch {
        return { ok: false, error: `unexpected response (HTTP ${response.status})` }
      }
    }

    // Extra wording next to a quality key: the user only has to reason about
    // bandwidth, so keep it short.
    const QUALITY_LABELS = { '720p15': '· 省带宽' }

    function CastIcon({ size }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round',
        strokeLinejoin: 'round', 'aria-hidden': true, style: { display: 'block' },
      },
      h('rect', { x: 2.4, y: 4.4, width: 19.2, height: 12.6, rx: 2.2 }),
      h('path', { d: 'M8.6 21h6.8' }),
      h('path', { d: 'M12 17.2V21' }),
      h('path', { d: 'M6.4 13.4a2.6 2.6 0 0 1 2.6 2.6' }),
      h('path', { d: 'M6.4 10.8a5.2 5.2 0 0 1 5.2 5.2' }),
      h('circle', { cx: 6.4, cy: 16, r: 0.95, fill: 'currentColor', stroke: 'none' }))
    }

    function Note({ kind = 'info', children }) {
      return h('div', { className: 'sc-note', 'data-kind': kind }, h('span', null, children))
    }

    function Panel() {
      const [snapshot, setSnapshot] = React.useState(null)
      const [layout, setLayout] = React.useState(null)
      const [devices, setDevices] = React.useState([])
      const [scanning, setScanning] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const [selected, setSelected] = React.useState(null)
      const [transport, setTransport] = React.useState('dlna')
      const [quality, setQuality] = React.useState('1080p25')
      const [audio, setAudio] = React.useState(false)

      const state = snapshot?.state
      const caps = snapshot?.capabilities
      const phase = state?.phase ?? 'idle'
      const active = phase === 'casting' || phase === 'connecting' || phase === 'guided'
      // The one-time FFmpeg download reports progress through /status, so the
      // panel keeps polling while it runs even though nothing is casting yet.
      const setupPhase = caps?.setup?.phase ?? 'idle'
      const setupRunning = setupPhase === 'downloading' || setupPhase === 'extracting'

      // Where the TV sits on the desktop: extend mode is only useful once the
      // user knows which way to drag a window.
      const describeLayout = (info) => {
        const list = info?.screens ?? []
        const primary = list.find(screen => screen.primary) ?? list[0]
        const extra = list.find(screen => screen !== primary)
        if (!primary || !extra) return ''
        const side = extra.x >= primary.x + primary.width ? t('sideRight')
          : extra.x + extra.width <= primary.x ? t('sideLeft')
            : extra.y >= primary.y + primary.height ? t('sideBelow') : t('sideAbove')
        return t('extendHint')
          .replace('{size}', `${extra.width}×${extra.height}`)
          .replace('{side}', side)
      }

      const refresh = React.useCallback(async () => {
        const next = await api('/status')
        if (next?.ok) setSnapshot(next)
      }, [])

      const scan = React.useCallback(async () => {
        setScanning(true)
        setNotice(null)
        const result = await api('/discover', { method: 'POST' })
        setScanning(false)
        if (!result?.ok) {
          setNotice({ kind: 'error', text: friendlyError(result?.error) })
          return
        }
        setDevices(result.devices ?? [])
        setSelected(current => current ?? result.devices?.[0]?.id ?? null)
      }, [])

      React.useEffect(() => {
        let alive = true
        void (async () => {
          const next = await api('/status')
          if (!alive) return
          if (next?.ok) {
            setSnapshot(next)
            setTransport(next.capabilities?.miracast?.supported ? 'miracast' : 'dlna')
            if (next.capabilities?.suggestedQuality) setQuality(next.capabilities.suggestedQuality)
          }
          await scan()
        })()
        return () => { alive = false }
      }, [scan])

      React.useEffect(() => {
        if (!active && !setupRunning) return undefined
        const timer = setInterval(() => { void refresh() }, 1800)
        return () => clearInterval(timer)
      }, [active, setupRunning, refresh])

      const start = async () => {
        setBusy(true)
        setNotice(null)
        const body = transport === 'miracast'
          ? { transport: 'miracast' }
          : { transport: 'dlna', id: selected, quality, audio }
        const result = await api('/start', { method: 'POST', body: JSON.stringify(body) })
        setBusy(false)
        if (!result?.ok) {
          setNotice({ kind: 'error', text: result?.error ?? t('error') })
        }
        await refresh()
      }

      const stop = async () => {
        setBusy(true)
        const result = await api('/stop', { method: 'POST' })
        setBusy(false)
        if (!result?.ok) setNotice({ kind: 'error', text: result?.error ?? t('error') })
        else if (result.note) setNotice({ kind: 'info', text: t('stopNote') })
        await refresh()
      }

      const installFfmpeg = async () => {
        const result = await api('/setup/ffmpeg', { method: 'POST' })
        if (!result?.ok) setNotice({ kind: 'error', text: result?.error ?? t('error') })
        await refresh()
      }

      const cancelSetup = async () => {
        await api('/setup/cancel', { method: 'POST' })
        await refresh()
      }

      const setMode = async (mode) => {
        const result = await api('/display', { method: 'POST', body: JSON.stringify({ mode }) })
        if (!result?.ok) setNotice({ kind: 'error', text: result?.error ?? t('error') })
        else if (result.layout) setLayout(result.layout)
        if (result?.pinned && !result.pinned.ok) {
          setNotice({ kind: 'info', text: t('extendPinFailed').replace('{detail}', result.pinned.detail ?? '') })
        }
        await refresh()
      }

      const reconnect = async () => {
        setBusy(true)
        setNotice(null)
        const result = await api('/reconnect', { method: 'POST' })
        setBusy(false)
        if (!result?.ok) setNotice({ kind: 'error', text: result?.error ?? t('error') })
        else setNotice({ kind: 'info', text: t('reconnectNote') })
        await refresh()
      }

      const stateLine = (() => {
        if (phase === 'casting') {
          const detail = state?.transport === 'dlna'
            ? (state?.viewers > 0 ? t('viewers') : t('waiting'))
            : (state?.device?.name ?? '')
          return { pulse: true, text: `${t('casting')}${detail ? ` · ${detail}` : ''}` }
        }
        if (phase === 'connecting') return { pulse: true, text: t('connecting') }
        if (phase === 'guided') return { pulse: true, text: t('guided') }
        if (phase === 'error') return { pulse: false, text: `${t('error')} · ${state?.error ?? ''}` }
        return { pulse: false, text: t('idle') }
      })()

      const miracastSupported = caps?.miracast?.supported !== false
      const ffmpegReady = Boolean(caps?.ffmpeg)

      return h('div', { className: 'sc-page' },
        h('style', null, styles),
        h('div', { className: 'sc-wrap' },
          h('div', { className: 'sc-head' },
            h('div', null,
              h('h1', { className: 'sc-title' }, t('title')),
              h('p', { className: 'sc-sub' }, t('subtitle'))),
            h('button', {
              className: 'sc-btn', disabled: scanning || active, onClick: () => { void scan() },
            }, scanning ? t('scanningShort') : t('rescan'))),

          !ffmpegReady && h('div', { className: 'sc-card sc-sect' },
            h('div', { className: 'sc-label' }, t('setupTitle')),
            h('p', { className: 'sc-hint' }, t('setupBody')),
            (() => {
              const info = caps?.setup ?? {}
              const total = info.total || info.archive?.bytes || 0
              const percent = total > 0 ? Math.min(100, Math.round(((info.received ?? 0) / total) * 100)) : 0
              const size = (bytes) => `${Math.max(0, Math.round(bytes / (1024 * 1024)))} MB`
              if (setupRunning) {
                return h('div', { className: 'sc-setup-run' },
                  h('p', { className: 'sc-hint' }, setupPhase === 'extracting'
                    ? t('setupExtracting')
                    : t('setupDownloading')
                        .replace('{percent}', String(percent))
                        .replace('{got}', size(info.received ?? 0))
                        .replace('{total}', size(total))),
                  h('div', { className: 'sc-bar' }, h('div', { className: 'sc-bar-fill', style: { width: `${percent}%` } })),
                  h('button', { className: 'sc-btn sc-btn-sm', onClick: () => { void cancelSetup() } }, t('setupCancel')))
              }
              return h('div', { className: 'sc-setup-idle' },
                setupPhase === 'error' ? h(Note, { kind: 'error' }, t('setupFailed').replace('{error}', info.error ?? '')) : null,
                h('div', { className: 'sc-row' },
                  h('button', {
                    className: 'sc-btn sc-btn-primary', onClick: () => { void installFfmpeg() },
                  }, setupPhase === 'error' ? t('setupRetry') : t('setupDownload')),
                  h('span', { className: 'sc-hint' }, t('setupMirrorOnly'))))
            })()),

          h('div', { className: 'sc-card sc-sect' },
            h('div', { className: 'sc-sect-head' },
              h('div', { className: 'sc-label' }, t('devices')),
              h('button', {
                className: 'sc-btn sc-btn-sm', disabled: scanning || active,
                onClick: () => { void scan() },
              }, scanning ? t('scanningShort') : t('scanNow'))),
            scanning
              ? h('p', { className: 'sc-hint' }, t('scanning'))
              : devices.length === 0
                ? h('div', { className: 'sc-empty' },
                    h('p', { className: 'sc-hint' }, t('noDevices')),
                    h('button', {
                      className: 'sc-btn sc-btn-primary', disabled: active,
                      onClick: () => { void scan() },
                    }, t('rescan')),
                    h('p', { className: 'sc-hint' }, t('scanHint')))
                : h('div', { className: 'sc-list' },
                    devices.map(device => h('button', {
                      key: device.id,
                      className: 'sc-dev',
                      'data-on': device.id === selected ? '1' : '0',
                      'data-stale': device.stale ? '1' : '0',
                      disabled: active,
                      onClick: () => setSelected(device.id),
                    },
                    h('span', { className: 'sc-dot' }),
                    h('span', { className: 'sc-dev-main' },
                      h('span', { className: 'sc-dev-name' }, device.name),
                      h('span', { className: 'sc-dev-meta' },
                        [device.model ?? device.manufacturer, device.address, device.stale ? t('stale') : undefined]
                          .filter(Boolean).join(' · '))))))),

          h('div', { className: 'sc-card sc-sect' },
            h('div', { className: 'sc-label' }, t('transport')),
            h('div', { className: 'sc-row' },
              h('label', { className: 'sc-opt' },
                h('input', {
                  type: 'radio', name: 'sc-transport', checked: transport === 'miracast',
                  disabled: active || !miracastSupported,
                  onChange: () => setTransport('miracast'),
                }),
                t('byMiracast')),
              h('label', { className: 'sc-opt' },
                h('input', {
                  type: 'radio', name: 'sc-transport', checked: transport === 'dlna',
                  disabled: active, onChange: () => setTransport('dlna'),
                }),
                t('byDlna'))),
            h('p', { className: 'sc-hint' }, transport === 'miracast' ? t('miracastSteps') : t('dlnaHint')),
            !miracastSupported && h(Note, { kind: 'info' }, t('miracastMissing')),
            transport === 'dlna' && h('div', { className: 'sc-row' },
              h('span', { className: 'sc-hint' }, t('quality')),
              h('select', {
                className: 'sc-select', value: quality, disabled: active,
                onChange: event => setQuality(event.target.value),
              }, (caps?.qualities ?? ['1080p25', '720p30']).map(key =>
                h('option', { key, value: key }, QUALITY_LABELS[key] ? `${key} ${QUALITY_LABELS[key]}` : key))),
              h('label', { className: 'sc-opt' },
                h('input', {
                  type: 'checkbox', checked: audio, disabled: active,
                  onChange: event => setAudio(event.target.checked),
                }),
                t('audio')))),

          h('div', { className: 'sc-actions' },
            h('button', {
              className: 'sc-btn sc-btn-primary',
              disabled: busy || (transport === 'dlna' && !active && !selected),
              onClick: () => { void (active ? stop() : start()) },
            }, busy ? t('starting') : active ? t('stop') : t('start')),
            transport === 'miracast' && !active && miracastSupported
              ? h('button', {
                  className: 'sc-btn',
                  onClick: async () => { await api('/cast-panel', { method: 'POST' }); await refresh() },
                }, t('openPanel'))
              : null,
            transport === 'miracast' && phase === 'casting'
              ? h('button', {
                  className: 'sc-btn',
                  disabled: busy,
                  onClick: () => { void reconnect() },
                }, t('reconnect'))
              : null,
            transport === 'miracast' && phase === 'casting'
              ? h('div', { className: 'sc-row' },
                  [['clone', t('mirror')], ['extend', t('extend')]].map(([mode, label]) =>
                    h('button', {
                      key: mode,
                      className: 'sc-btn',
                      onClick: () => { void setMode(mode) },
                    }, (state?.displayMode === mode ? '✓ ' : '') + label)))
              : null,

            transport === 'miracast' && phase === 'casting' && state?.displayMode === 'extend'
              ? h('p', { className: 'sc-hint' }, describeLayout(layout) || t('extendFallback'))
              : null),

          h('div', { className: 'sc-state' },
            stateLine.pulse ? h('span', { className: 'sc-pulse' }) : null,
            h('span', null, stateLine.text)),

          // Mirroring shares the Wi-Fi radio: a starved link is the usual reason
          // for lag, so say so with the measured numbers instead of guessing.
          transport === 'miracast' && phase === 'casting' && state?.link &&
          (state.link.p2pMbps === undefined || state.link.p2pMbps < 40)
            ? h(Note, { kind: 'info' }, t('linkSlow')
              .replace('{speed}', state.link.p2pMbps === undefined ? '?' : String(state.link.p2pMbps))
              .replace('{band}', state.link.band || '?')
              .replace('{rssi}', state.link.rssiDb === undefined ? '?' : String(state.link.rssiDb)))
            : null,

          notice ? h(Note, { kind: notice.kind }, notice.text) : null,

          h('p', { className: 'sc-foot' },
            caps?.localAddress ? `LAN ${caps.localAddress}` : ''),
        ))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        try {
          if (ctx.locale?.register) {
            ctx.locale.register(NS, { zh, en })
            t = ctx.locale.bind(NS)
          }
        } catch {
          // Without the locale service the built-in dictionary still renders.
        }
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 15,
          locale: NS,
          label: () => t('panel'),
        }, CastIcon))
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, Panel))
      },
    }
  },
})