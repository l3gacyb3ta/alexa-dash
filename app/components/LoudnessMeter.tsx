'use client';

import { useEffect, useRef, useState } from 'react';
import {
  BATCH_SIZE,
  DBFS_FLOOR,
  MAX_PENDING,
  POLL_MS,
  WINDOW_MS,
  amplitudeToDbfs,
  meterPercent,
  powerToDbfs,
  type LoudnessSample,
} from '@/app/lib/loudness';
import { SampleQueue } from '@/app/lib/loudness-queue';

const DEVICE = process.env.NEXT_PUBLIC_LOUDNESS_DEVICE ?? 'office';
const TOKEN = process.env.NEXT_PUBLIC_LOUDNESS_INGEST_TOKEN;

/**
 * A POST that never settles used to pin the send lock open forever, and the
 * queue grew for as long as it hung. Bound the request instead.
 */
const POST_TIMEOUT_MS = 20_000;

/**
 * AbortSignal.timeout needs Chrome 103+, and the panel's WebView may well be
 * older. Calling it unguarded would throw inside every flush and log nothing at
 * all, so fall back to an AbortController and finally to no timeout.
 */
function abortAfter(ms: number): AbortSignal | undefined {
  try {
    if (typeof AbortSignal?.timeout === 'function') return AbortSignal.timeout(ms);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  } catch {
    return undefined;
  }
}

type Status = 'starting' | 'listening' | 'unsupported' | 'denied' | 'error';

const STATUS_LABEL: Record<Exclude<Status, 'listening'>, string> = {
  starting: 'mic…',
  unsupported: 'no mic api',
  denied: 'mic denied',
  error: 'mic error',
};

export default function LoudnessMeter({ invert = false }: { invert?: boolean }) {
  const [status, setStatus] = useState<Status>('starting');
  const [detail, setDetail] = useState('');
  const [latest, setLatest] = useState<LoudnessSample | null>(null);

  // Kept in a ref so the pagehide handler always sees the live queue.
  const pendingRef = useRef<SampleQueue>(new SampleQueue(MAX_PENDING));

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    let windowTimer: ReturnType<typeof setInterval> | undefined;
    let gestureListener: (() => void) | undefined;

    // Accumulators for the window currently in flight.
    let sumSquares = 0;
    let frames = 0;
    let peak = 0;
    let sending = false;

    const pending = pendingRef.current;

    async function flush() {
      if (sending || pending.size === 0) return;
      sending = true;
      const batch = pending.take();
      try {
        const res = await fetch('/api/loudness', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
          },
          body: JSON.stringify({ device: DEVICE, samples: batch }),
          signal: abortAfter(POST_TIMEOUT_MS),
        });
        // 4xx means this batch will never be accepted — drop it rather than
        // retrying forever. Only 5xx and network failures are worth requeueing.
        if (!res.ok && res.status >= 500) throw new Error(String(res.status));
        if (!res.ok) console.warn(`loudness: dropped ${batch.length} windows (${res.status})`);
      } catch {
        pending.requeue(batch);
      } finally {
        sending = false;
      }
    }

    function closeWindow() {
      if (frames === 0) return; // context suspended, or we never got audio
      const sample: LoudnessSample = {
        ts: new Date().toISOString(),
        leqDbfs: powerToDbfs(sumSquares / frames),
        peakDbfs: amplitudeToDbfs(peak),
        frames,
      };
      sumSquares = 0;
      frames = 0;
      peak = 0;

      setLatest(sample);
      pending.push(sample);
      if (pending.size >= BATCH_SIZE) void flush();
    }

    async function start() {
      // getUserMedia is only exposed in a secure context — https:// or
      // localhost. Plain http:// over the LAN leaves mediaDevices undefined.
      if (!navigator.mediaDevices?.getUserMedia) {
        // Almost always an insecure origin, but say which so it isn't a guess.
        const why = window.isSecureContext ? 'no mediaDevices' : 'insecure origin';
        console.error(`loudness: getUserMedia unavailable (${why}) at ${location.origin}`);
        setStatus('unsupported');
        setDetail(why);
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            // All three must be off. They are tuned for voice calls and would
            // renormalise exactly the level we are trying to measure.
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        });
      } catch (e) {
        // The distinction matters: NotAllowedError means the request reached
        // the permission layer and was refused, NotFoundError means there was
        // no input device, NotReadableError means something else holds the mic.
        const name = e instanceof DOMException ? e.name : 'Error';
        const message = e instanceof Error ? e.message : String(e);
        console.error(`loudness: getUserMedia failed — ${name}: ${message}`, {
          secureContext: window.isSecureContext,
          origin: location.origin,
        });
        setStatus(name === 'NotAllowedError' ? 'denied' : 'error');
        setDetail(name);
        return;
      }

      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      audioCtx = new AudioContext();
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      // Deliberately not connected to destination — we are measuring, not
      // playing. Routing mic to speakers on a wall panel would feed back.
      audioCtx.createMediaStreamSource(stream).connect(analyser);

      // Chrome allows an AudioContext to autostart once mic permission is
      // granted, but fall back to the first touch on the panel if it doesn't.
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume();
        // { once: true } only removes itself if it fires. If the context
        // resumes on its own the listener would outlive the component, holding
        // the AudioContext alive with it.
        gestureListener = () => void audioCtx?.resume();
        document.addEventListener('pointerdown', gestureListener, { once: true });
      }

      const buf = new Float32Array(analyser.fftSize);
      pollTimer = setInterval(() => {
        // A suspended context hands back a buffer of zeros. Counting those
        // frames would look identical to a genuinely silent room and log a
        // fabricated -100 dBFS window, so skip until capture is actually live.
        if (audioCtx?.state !== 'running') return;
        analyser.getFloatTimeDomainData(buf);
        for (let i = 0; i < buf.length; i++) {
          const v = buf[i];
          sumSquares += v * v;
          const a = v < 0 ? -v : v;
          if (a > peak) peak = a;
        }
        frames += buf.length;
      }, POLL_MS);

      windowTimer = setInterval(closeWindow, WINDOW_MS);
      setStatus('listening');
    }

    void start();

    // A kiosk reload shouldn't silently eat the last minute of readings.
    const onHide = () => {
      if (pending.size === 0) return;
      const body = JSON.stringify({ device: DEVICE, samples: pending.snapshot() });
      const url = TOKEN ? `/api/loudness?token=${encodeURIComponent(TOKEN)}` : '/api/loudness';
      // Clear on a queued beacon, otherwise the cleanup flush below posts the
      // same windows a second time and every reload duplicates a minute of data.
      if (navigator.sendBeacon?.(url, new Blob([body], { type: 'application/json' }))) {
        pending.clear();
      }
    };
    window.addEventListener('pagehide', onHide);

    return () => {
      cancelled = true;
      window.removeEventListener('pagehide', onHide);
      if (gestureListener) document.removeEventListener('pointerdown', gestureListener);
      clearInterval(pollTimer);
      clearInterval(windowTimer);
      stream?.getTracks().forEach((t) => t.stop());
      void audioCtx?.close();
      void flush();
    };
  }, []);

  if (status !== 'listening' || !latest) {
    const label = STATUS_LABEL[status === 'listening' ? 'starting' : status];
    return (
      <span
        style={{ color: invert ? 'var(--p-bg)' : 'var(--p-c2)', opacity: 0.5 }}
        className="font-mono text-xs tabular-nums"
        title={detail}
      >
        {detail ? `${label} · ${detail}` : label}
      </span>
    );
  }

  return (
    <div className="flex items-center gap-2" title={`peak ${latest.peakDbfs.toFixed(1)} dBFS`}>
      <div
        className="h-1 w-10 overflow-hidden rounded-full"
        style={{ backgroundColor: invert ? 'var(--p-bg)' : 'var(--p-c2)', opacity: 0.25 }}
      >
        <div
          className="h-full transition-[width] duration-500 ease-out"
          style={{
            width: `${meterPercent(latest.leqDbfs)}%`,
            backgroundColor: invert ? 'var(--p-bg)' : 'var(--p-c1)',
          }}
        />
      </div>
      <span
        style={{ color: invert ? 'var(--p-bg)' : 'var(--p-c1)', opacity: invert ? 0.7 : 1 }}
        className="font-mono text-xs tabular-nums"
      >
        {latest.leqDbfs <= DBFS_FLOOR ? '—' : latest.leqDbfs.toFixed(1)} dBFS
      </span>
    </div>
  );
}
