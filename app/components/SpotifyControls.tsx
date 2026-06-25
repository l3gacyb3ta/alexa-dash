'use client';

import { useEffect, useState, useCallback } from 'react';

type PlayerState = {
  active: boolean;
  isPlaying?: boolean;
  trackName?: string;
  artistName?: string;
  albumArt?: string;
};

function SkipPrev() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
      <path d="M6 6h2v12H6zm3.5 6 8.5 6V6z" />
    </svg>
  );
}
function SkipNext() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
      <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
    </svg>
  );
}
function Pause() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="w-12 h-12">
      <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
    </svg>
  );
}
function Play() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="w-12 h-12">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

export default function SpotifyControls() {
  const [state, setState] = useState<PlayerState | null>(null);

  const fetchState = useCallback(async () => {
    try {
      const res = await fetch('/api/spotify/player');
      setState(await res.json());
    } catch {
      // ignore network errors
    }
  }, []);

  useEffect(() => {
    fetchState();
    const id = setInterval(fetchState, 5000);
    return () => clearInterval(id);
  }, [fetchState]);

  const control = async (action: string) => {
    await fetch('/api/spotify/player', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    setTimeout(fetchState, 400);
  };

  if (!state) {
    return <div className="text-xs text-gray-600">Connecting…</div>;
  }

  if (!state.active) {
    return <div className="text-xs text-gray-600">No active player</div>;
  }

  return (
    <div className="flex flex-col gap-4 w-full">
      {state.albumArt && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={state.albumArt}
          alt=""
          className="w-full aspect-square rounded object-cover mx-auto"
          style={{
            filter: "drop-shadow(0px 0px 1px var(--p-c1))"
          }}
        />
      )}
      <div className="min-w-0 w-full">
        <div style={{ color: 'var(--p-c1)' }} className="text-sm font-medium truncate">{state.trackName}</div>
        <div style={{ color: 'var(--p-c2)' }} className="text-xs truncate">{state.artistName}</div>
      </div>

      <div className="flex items-center justify-center gap-5">
        <button
          onClick={() => control('prev')}
          style={{ color: 'var(--p-c2)' }}
          aria-label="Previous"
        >
          <SkipPrev />
        </button>
        <button
          onClick={() => control(state.isPlaying ? 'pause' : 'play')}
          style={{ color: 'var(--p-c1)' }}
          aria-label={state.isPlaying ? 'Pause' : 'Play'}
        >
          {state.isPlaying ? <Pause /> : <Play />}
        </button>
        <button
          onClick={() => control('next')}
          style={{ color: 'var(--p-c2)' }}
          aria-label="Next"
        >
          <SkipNext />
        </button>
      </div>
    </div>
  );
}
