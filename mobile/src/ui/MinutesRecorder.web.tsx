import React, { useEffect, useRef, useState } from 'react'
import { Alert, View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { radius, spacing, usePalette } from '../theme'
import { useT } from '../i18n'
import { uuid4 } from '../lib/attendance'
import { setBusy } from '../lib/busy'
import * as store from '../lib/webStore'
import { formatDuration, uploadRecordingBlob, type MinutesDraft } from '../api/minutes'
import { ProgressBar } from './index'
import { ScalePressable } from './pressable'
import { useCardStyle } from './v2'
import { MText } from './minutes'

// Recording the reading on the iPhone website (docs/MEMBER-PWA-REQUIREMENTS.md
// §6, WEB-SEC-3/4/5). Same steps as Android's MinutesRecorder, with what a
// browser needs: the sound is saved to the phone every 10 seconds, the screen
// is kept on, and when iOS stops the recording (a call, a locked screen,
// another app) the part so far is kept and offered.
const MAX_MS = 90 * 60 * 1000
const WARN_MS = 85 * 60 * 1000
const SAVE_EVERY_MS = 10_000
// MP4 first: iPhones play it. WebM only where a browser can't record MP4.
const FORMATS = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']

interface Saved { recId: string; uploadId: string; mime: string; durationMs: number | null; name?: string; stopped?: boolean }
interface Ready { blob: Blob; durationMs: number | null; uploadId: string; name?: string }
interface Live { recId: string; uploadId: string; mime: string; recorder: MediaRecorder; stream: MediaStream; parts: Blob[]; seq: number; saved: Promise<unknown>; before: number; since: number | null; interrupted: boolean; closed: boolean; stopMeter: () => void }
type Phase = 'idle' | 'starting' | 'recording' | 'paused' | 'review' | 'uploading' | 'failed'

const isIos = (): boolean => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
const elapsedOf = (l: Live): number => l.before + (l.since === null ? 0 : Date.now() - l.since)

export function MinutesRecorder({ reportId, slug, hasAudio, onUploaded }: { reportId: number; slug?: string; hasAudio: boolean; onUploaded: (draft: MinutesDraft) => void }): React.ReactElement {
  const p = usePalette()
  const card = useCardStyle()
  const { t } = useT()
  const [phase, setPhase] = useState<Phase>('idle')
  const [ready, setReady] = useState<Ready | null>(null)
  const [restored, setRestored] = useState(false)
  const [stoppedAt, setStoppedAt] = useState<number | null>(null)
  const [unsaved, setUnsaved] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [levels, setLevels] = useState<number[]>([])
  const [progress, setProgress] = useState({ sent: 0, total: 1 })
  const live = useRef<Live | null>(null)
  const mounted = useRef(true)
  const warned = useRef(false)
  const level = useRef(0.08)
  const wake = useRef<WakeLockSentinel | null>(null)
  const metaKey = store.recKey(slug, reportId)
  const busyKey = `recording:${reportId}`

  // A recording made earlier and not yet uploaded, even one cut off by a
  // crash or a reload, is offered back
  useEffect(() => {
    mounted.current = true
    void (async () => {
      try {
        const saved = await store.get<Saved>(metaKey)
        if (!saved || live.current) return
        const parts = await store.all<ArrayBuffer>(store.chunkPrefix(slug, reportId, saved.recId))
        if (parts.length === 0) return void store.remove(metaKey)
        if (!mounted.current || live.current) return
        setReady({ blob: new Blob(parts, { type: saved.mime }), durationMs: saved.durationMs, uploadId: saved.uploadId, name: saved.name })
        setRestored(true)
        setPhase('review')
      } catch { /* storage blocked: nothing was kept */ }
    })()
    return () => {
      mounted.current = false
      // Leaving this step stops the recording; it is offered on return
      if (live.current) stop()
      releaseWake()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metaKey])

  useEffect(() => {
    setBusy(busyKey, phase === 'starting' || phase === 'recording' || phase === 'paused' || phase === 'uploading')
    return () => setBusy(busyKey, false)
  }, [phase, busyKey])

  // The clock, the level bars and the 85/90-minute limits
  useEffect(() => {
    if (phase !== 'recording') return
    const timer = setInterval(() => {
      const l = live.current
      if (!l) return
      const ms = elapsedOf(l)
      setElapsed(ms)
      setLevels((ls) => [...ls.slice(-27), level.current])
      if (ms >= WARN_MS && !warned.current) {
        warned.current = true
        Alert.alert(t('mob.mmRecNearLimit'), t('mob.mmRecNearLimitBody'))
      }
      if (ms >= MAX_MS) stop()
    }, 250)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase])

  // iOS takes the microphone away when the screen locks or another app opens
  useEffect(() => {
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        if (live.current && isIos()) interrupt()
      } else if (live.current) keepScreenOn()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function keepScreenOn(): void {
    navigator.wakeLock?.request('screen').then((w) => {
      if (live.current) wake.current = w
      else w.release().catch(() => {})
    }).catch(() => {})
  }
  function releaseWake(): void {
    wake.current?.release().catch(() => {})
    wake.current = null
  }

  const saveMeta = (m: Saved): Promise<unknown> => store.put(metaKey, m)
  const forget = async (): Promise<void> => {
    await store.remove(metaKey).catch(() => {})
    await store.removeUnder(store.chunkPrefix(slug, reportId)).catch(() => {})
  }

  const start = async (): Promise<void> => {
    if (phase === 'starting') return
    setPhase('starting')
    let stream: MediaStream
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('no recorder')
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
    } catch (err) {
      setPhase('idle')
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        Alert.alert(t('mob.mmMicOff'), t('mob.mmMicOffBodyWeb'), [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('mob.mmRetry'), onPress: () => void start() }
        ])
      } else Alert.alert(t('mob.mmRecFailed'), t('mob.mmRecFailedBody'))
      return
    }
    // Left the step while the microphone question was open
    if (!mounted.current) {
      stream.getTracks().forEach((tr) => tr.stop())
      return
    }
    try {
      const mime = FORMATS.find((f) => MediaRecorder.isTypeSupported(f)) ?? ''
      const recorder = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 64000 })
      const l: Live = {
        recId: uuid4(), uploadId: uuid4(), mime: (recorder.mimeType || mime || 'audio/mp4').split(';')[0], recorder, stream,
        parts: [], seq: 0, saved: Promise.resolve(), before: 0, since: Date.now(), interrupted: false, closed: false, stopMeter: meter(stream)
      }
      live.current = l
      recorder.ondataavailable = (e) => {
        if (!e.data || e.data.size === 0) return
        l.parts.push(e.data)
        const key = `${store.chunkPrefix(slug, reportId, l.recId)}${String(l.seq++).padStart(6, '0')}`
        const durationMs = Math.round(elapsedOf(l))
        l.saved = l.saved
          .then(async () => {
            await store.put(key, await e.data.arrayBuffer())
            await saveMeta({ recId: l.recId, uploadId: l.uploadId, mime: l.mime, durationMs })
          })
          .catch(() => { if (mounted.current) setUnsaved(true) })
      }
      recorder.onstop = () => void finish(l)
      recorder.onerror = () => interrupt()
      // A phone call mutes or ends the microphone
      const track = stream.getAudioTracks()[0]
      if (track) {
        track.onended = () => interrupt()
        track.onmute = () => { setTimeout(() => { if (track.muted) interrupt() }, 1000) }
      }
      await forget() // an older recording, replaced by this one
      if (live.current !== l) return // left the step meanwhile
      recorder.start(SAVE_EVERY_MS)
      l.since = Date.now()
      warned.current = false
      setUnsaved(false)
      setElapsed(0)
      setLevels([])
      setStoppedAt(null)
      setRestored(false)
      setPhase('recording')
      keepScreenOn()
    } catch {
      live.current = null
      stream.getTracks().forEach((tr) => tr.stop())
      setPhase('idle')
      Alert.alert(t('mob.mmRecFailed'), t('mob.mmRecFailedBody'))
    }
  }

  // Bars that move with the voice; the recording doesn't depend on them
  function meter(stream: MediaStream): () => void {
    try {
      const ctx = new AudioContext()
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 512
      ctx.createMediaStreamSource(stream).connect(analyser)
      const data = new Uint8Array(analyser.fftSize)
      const timer = setInterval(() => {
        analyser.getByteTimeDomainData(data)
        let sum = 0
        for (const v of data) sum += ((v - 128) / 128) ** 2
        level.current = Math.max(0.08, Math.min(1, Math.sqrt(sum / data.length) * 4))
      }, 200)
      return () => { clearInterval(timer); ctx.close().catch(() => {}) }
    } catch {
      return () => {}
    }
  }

  const pause = (): void => {
    const l = live.current
    if (!l || l.recorder.state !== 'recording') return
    l.before = elapsedOf(l)
    l.since = null
    l.recorder.pause()
    setPhase('paused')
  }
  const resume = (): void => {
    const l = live.current
    if (!l || l.recorder.state !== 'paused') return
    l.recorder.resume()
    l.since = Date.now()
    setPhase('recording')
  }

  function stop(): void {
    const l = live.current
    if (!l || l.closed) return
    l.closed = true
    l.before = elapsedOf(l)
    l.since = null
    if (l.recorder.state === 'inactive') void finish(l)
    else l.recorder.stop() // delivers the last piece, then onstop
  }
  function interrupt(): void {
    const l = live.current
    if (!l || l.closed) return
    l.interrupted = true
    stop()
  }

  async function finish(l: Live): Promise<void> {
    if (live.current !== l) return
    // The recorder may also stop by itself
    if (!l.closed) {
      l.closed = true
      l.interrupted = true
      l.before = elapsedOf(l)
      l.since = null
    }
    live.current = null
    l.stopMeter()
    l.stream.getTracks().forEach((tr) => { tr.onended = null; tr.onmute = null; tr.stop() })
    releaseWake()
    const durationMs = Math.round(l.before)
    const blob = new Blob(l.parts, { type: l.mime })
    if (blob.size === 0) {
      if (!mounted.current) return
      setPhase('idle')
      Alert.alert(t('mob.mmRecFailed'), t('mob.mmRecFailedBody'))
      return
    }
    if (mounted.current) {
      setReady({ blob, durationMs, uploadId: l.uploadId })
      setStoppedAt(l.interrupted ? durationMs : null)
      setPhase('review')
    }
    await l.saved
    await saveMeta({ recId: l.recId, uploadId: l.uploadId, mime: l.mime, durationMs, stopped: true }).catch(() => { if (mounted.current) setUnsaved(true) })
  }

  const recordAgain = (): void => {
    Alert.alert(t('mob.mmRecDeleteQ'), t('mob.mmRecDeleteBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('mob.mmRecDelete'),
        style: 'destructive',
        onPress: () => {
          void forget()
          setReady(null)
          setStoppedAt(null)
          setRestored(false)
          setPhase('idle')
        }
      }
    ])
  }

  const chooseFile = (): void => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'audio/*'
    input.style.display = 'none'
    input.setAttribute('data-testid', 'recording-file')
    input.addEventListener('cancel', () => input.remove())
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      input.remove()
      if (file) void keepFile(file)
    })
    document.body.appendChild(input)
    input.click()
  }
  const keepFile = async (file: File): Promise<void> => {
    try {
      const data = await file.arrayBuffer()
      const saved: Saved = { recId: uuid4(), uploadId: uuid4(), mime: file.type || 'audio/mp4', durationMs: null, name: file.name, stopped: true }
      await forget()
      setUnsaved(false)
      try {
        await store.put(`${store.chunkPrefix(slug, reportId, saved.recId)}000000`, data)
        await saveMeta(saved)
      } catch {
        setUnsaved(true)
      }
      setReady({ blob: new Blob([data], { type: saved.mime }), durationMs: null, uploadId: saved.uploadId, name: file.name })
      setStoppedAt(null)
      setRestored(false)
      setPhase('review')
    } catch {
      Alert.alert(t('mob.mmPickFailed'), t('mob.mmPickFailedBody'))
    }
  }

  const upload = async (): Promise<void> => {
    if (!ready) return
    setPhase('uploading')
    setProgress({ sent: 0, total: 1 })
    try {
      const draft = await uploadRecordingBlob(reportId, ready.blob, ready.uploadId, ready.durationMs, (sent, total) => setProgress({ sent, total }))
      // Only now is it safe to remove it from the phone
      await forget()
      setReady(null)
      setStoppedAt(null)
      setPhase('idle')
      onUploaded(draft)
    } catch {
      setPhase('failed')
    }
  }

  const big = (icon: keyof typeof Ionicons.glyphMap, label: string, onPress: () => void, tone: 'primary' | 'danger' | 'soft'): React.ReactElement => {
    const bg = tone === 'primary' ? p.primary : tone === 'danger' ? p.danger : p.primarySoft
    const fg = tone === 'soft' ? p.primaryOnSoft : p.onPrimary
    return (
      <ScalePressable accessibilityRole="button" haptic="impact" onPress={onPress} style={{ flex: 1, minHeight: 64, borderRadius: 32, backgroundColor: bg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
        <Ionicons name={icon} size={22} color={fg} />
        <MText weight="semibold" color={fg} style={{ flexShrink: 1, textAlign: 'center' }}>{label}</MText>
      </ScalePressable>
    )
  }
  const notKept = unsaved ? <MText size="caption" weight="semibold" color={p.warning} style={{ textAlign: 'center' }}>{t('mob.mmRecNotKept')}</MText> : null

  if (phase === 'recording' || phase === 'paused') {
    const on = phase === 'recording'
    return (
      <View style={[card, { padding: spacing.lg, gap: spacing.md, alignItems: 'center' }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.pill, backgroundColor: on ? p.dangerBg : p.warningBg }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: on ? p.danger : p.warning }} />
          <MText size="caption" weight="semibold" color={on ? p.danger : p.warning}>{on ? t('mob.mmRecording') : t('mob.mmPaused')}</MText>
        </View>
        <MText size="hero" weight="bold" style={{ fontVariant: ['tabular-nums'] }}>{formatDuration(elapsed) || '0:00'}</MText>
        <View aria-hidden style={{ height: 48, flexDirection: 'row', alignItems: 'center', gap: 3 }}>
          {levels.map((l, i) => <View key={i} style={{ width: 5, height: Math.round(6 + l * 42), borderRadius: 3, backgroundColor: on ? p.primary : p.border }} />)}
        </View>
        {notKept}
        <View style={{ flexDirection: 'row', gap: spacing.md, alignSelf: 'stretch' }}>
          {on ? big('pause', t('mob.mmPause'), pause, 'soft') : big('mic', t('mob.mmResume'), resume, 'soft')}
          {big('stop', t('mob.mmStop'), stop, 'danger')}
        </View>
        <MText size="micro" color={p.textMuted} style={{ textAlign: 'center' }}>{t('mob.mmRecStayHere')}</MText>
      </View>
    )
  }

  if ((phase === 'review' || phase === 'failed' || phase === 'uploading') && ready) {
    return (
      <View style={[card, { padding: spacing.lg, gap: spacing.md }]}>
        {stoppedAt !== null ? (
          <MText size="caption" weight="semibold" color={p.warning} accessibilityLiveRegion="polite">{t('mob.mmRecStoppedAt', { d: formatDuration(stoppedAt) || '0:00' })}</MText>
        ) : restored ? <MText size="caption" weight="semibold" color={p.warning}>{t('mob.mmRecRestored')}</MText> : null}
        <ReviewPlayer blob={ready.blob} title={ready.name ?? t('mob.mmYourRecording')} durationMs={ready.durationMs} />
        {notKept}
        {phase === 'uploading' ? (
          <View style={{ gap: spacing.xs }} accessibilityLiveRegion="polite">
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <MText size="caption" weight="semibold">{t('mob.mmUploadingRec')}</MText>
              <MText size="caption" color={p.textMuted}>{`${(progress.sent / 1048576).toFixed(1)} / ${(progress.total / 1048576).toFixed(1)} MB`}</MText>
            </View>
            <ProgressBar value={progress.sent / Math.max(1, progress.total)} />
            <MText size="micro" color={p.textMuted}>{t('mob.mmUploadResumes')}</MText>
          </View>
        ) : (
          <>
            {phase === 'failed' ? <MText size="caption" weight="semibold" color={p.danger}>{t('mob.mmUploadFailed')}</MText> : null}
            {big('cloud-upload-outline', phase === 'failed' ? t('mob.mmResumeUpload') : t('mob.mmUseRecording'), () => void upload(), 'primary')}
            {big('refresh', t('mob.mmRecordAgain'), recordAgain, 'soft')}
            {big('document-attach-outline', t('mob.mmChooseFile'), chooseFile, 'soft')}
          </>
        )}
      </View>
    )
  }

  return (
    <View style={[card, { padding: spacing.lg, gap: spacing.md }]}>
      <MText color={p.textMuted}>{hasAudio ? t('mob.mmRecReplaceIntro') : t('mob.mmRecIntro')}</MText>
      <MText size="caption" color={p.textMuted}>{t('mob.mmRecStayHere')}</MText>
      {big('mic', hasAudio ? t('mob.mmRecordNew') : t('mob.mmStartRecording'), () => void start(), 'primary')}
      <ScalePressable accessibilityRole="button" onPress={chooseFile} style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
        <MText weight="semibold" color={p.primary}>{t('mob.mmChooseFile')}</MText>
      </ScalePressable>
    </View>
  )
}

// Listen back before keeping a recording
function ReviewPlayer({ blob, title, durationMs }: { blob: Blob; title: string; durationMs: number | null }): React.ReactElement {
  const p = usePalette()
  const { t } = useT()
  const audio = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState(false)
  const [now, setNow] = useState(0)
  const [length, setLength] = useState<number | null>(null)

  useEffect(() => {
    const url = URL.createObjectURL(blob)
    const el = new Audio(url)
    el.ontimeupdate = () => setNow(el.currentTime * 1000)
    el.onplay = () => setPlaying(true)
    el.onpause = () => setPlaying(false)
    el.onended = () => setPlaying(false)
    el.onloadedmetadata = () => { if (Number.isFinite(el.duration)) setLength(el.duration * 1000) }
    audio.current = el
    return () => {
      el.pause()
      el.removeAttribute('src')
      URL.revokeObjectURL(url)
    }
  }, [blob])

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <ScalePressable
        accessibilityRole="button"
        accessibilityLabel={playing ? t('mob.mmPause') : t('mob.mmPlay')}
        onPress={() => { if (playing) audio.current?.pause(); else audio.current?.play().catch(() => {}) }}
        style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: p.primarySoft, alignItems: 'center', justifyContent: 'center' }}
      >
        <Ionicons name={playing ? 'pause' : 'play'} size={24} color={p.primaryOnSoft} />
      </ScalePressable>
      <View style={{ flex: 1 }}>
        <MText weight="semibold" numberOfLines={1}>{title}</MText>
        <MText size="caption" color={p.textMuted}>{`${formatDuration(now) || '0:00'} / ${formatDuration(durationMs ?? length) || '—'}`}</MText>
      </View>
    </View>
  )
}
