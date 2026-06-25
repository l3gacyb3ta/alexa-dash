import { getSpotifyToken } from '@/app/lib/spotify';
import { NextRequest } from 'next/server';

const BASE = 'https://api.spotify.com/v1/me/player';

export async function GET() {
  const token = await getSpotifyToken();
  const res = await fetch(BASE, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });

  if (res.status === 204) return Response.json({ active: false });
  if (!res.ok) return Response.json({ error: res.status }, { status: res.status });

  const d = await res.json();
  return Response.json({
    active: true,
    isPlaying: d.is_playing,
    trackName: d.item?.name ?? null,
    artistName: d.item?.artists?.map((a: { name: string }) => a.name).join(', ') ?? null,
    albumArt: d.item?.album?.images?.[1]?.url ?? d.item?.album?.images?.[0]?.url ?? null,
    progressMs: d.progress_ms ?? 0,
    durationMs: d.item?.duration_ms ?? 0,
  });
}

const ACTIONS: Record<string, { path: string; method: string }> = {
  play:  { path: '/play',     method: 'PUT'  },
  pause: { path: '/pause',    method: 'PUT'  },
  next:  { path: '/next',     method: 'POST' },
  prev:  { path: '/previous', method: 'POST' },
};

export async function POST(request: NextRequest) {
  const { action } = await request.json();
  const endpoint = ACTIONS[action];
  if (!endpoint) return Response.json({ error: 'unknown action' }, { status: 400 });

  const token = await getSpotifyToken();
  const res = await fetch(`${BASE}${endpoint.path}`, {
    method: endpoint.method,
    headers: { Authorization: `Bearer ${token}` },
  });

  return new Response(null, { status: res.ok || res.status === 204 ? 204 : res.status });
}
