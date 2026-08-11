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

const DEVICE = process.env.NEXT_PUBLIC_LOUDNESS_DEVICE ?? 'office';
const TOKEN = process.env.NEXT_PUBLIC_LOUDNESS_INGEST_TOKEN;

type Status = 'starting' | 'listening' | 'unsupported' | 'denied' | 'error';

const STATUS_LABEL: Record<Exclude<Status, 'listening'>, string> = {
  starting: 'mic…',
  unsupported: 'no mic api',
  denied: 'mic denied',
  error: 'mic error',
};

export default function LoudnessMeter({ invert = false }: { invert?: boolean }) {
  const [status, setStatus] = useState<Status>('starting');
  const [latest, setLatest] = useState<LoudnessSample | null>(null);

  // Kept in a ref so the pagehide handler always sees the live queue.
  const pendingRef = useRef<LoudnessSample[]>([]);

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    let windowTimer: ReturnType<typeof setInterval> | undefined;

    // Accumulators for the window currently in flight.
    let sumSquares = 0;
    let frames = 0;
    let peak = 0;
    let sending = false;

    const pending = pendingRef.current;

    async function flush() {
      if (sending || pending.length === 0) return;
      sending = true;
      const batch = pending.splice(0, pending.length);
      try {
        const res = await fetch('/api/loudness', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
          },
          body: JSON.stringify({ device: DEVICE, samples: batch }),
        });
        // 4xx means this batch will never be accepted — drop it rather than
        // retrying forever. Only 5xx and network failures are worth requeueing.
        if (!res.ok && res.status >= 500) throw new Error(String(res.status));
        if (!res.ok) console.warn(`loudness: dropped ${batch.length} windows (${res.status})`);
      } catch {
        pending.unshift(...batch);
        if (pending.length > MAX_PENDING) {
          pending.splice(0, pending.length - MAX_PENDING);
        }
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
      if (pending.length >= BATCH_SIZE) void flush();
    }

    async function start() {
      // getUserMedia is only exposed in a secure context — https:// or
      // localhost. Plain http:// over the LAN leaves mediaDevices undefined.
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('unsupported');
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
        const name = e instanceof DOMException ? e.name : '';
        setStatus(name === 'NotAllowedError' ? 'denied' : 'error');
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
        const onGesture = () => void audioCtx?.resume();
        document.addEventListener('pointerdown', onGesture, { once: true });
      }

      const buf = new Float32Array(analyser.fftSize);
      pollTimer = setInterval(() => {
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
      if (pending.length === 0) return;
      const body = JSON.stringify({ device: DEVICE, samples: pending });
      const url = TOKEN ? `/api/loudness?token=${encodeURIComponent(TOKEN)}` : '/api/loudness';
      navigator.sendBeacon?.(url, new Blob([body], { type: 'application/json' }));
    };
    window.addEventListener('pagehide', onHide);

    return () => {
      cancelled = true;
      window.removeEventListener('pagehide', onHide);
      clearInterval(pollTimer);
      clearInterval(windowTimer);
      stream?.getTracks().forEach((t) => t.stop());
      void audioCtx?.close();
      void flush();
    };
  }, []);

  if (status !== 'listening' || !latest) {
    return (
      <span
        style={{ color: invert ? 'var(--p-bg)' : 'var(--p-c2)', opacity: 0.5 }}
        className="font-mono text-xs tabular-nums"
      >
        {STATUS_LABEL[status === 'listening' ? 'starting' : status]}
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
        {latest.leqDbfs <= DBFS_FLOOR ? '—' : latest.leqDbfs.toFixed(1)} dB
      </span>
    </div>
  );
}
