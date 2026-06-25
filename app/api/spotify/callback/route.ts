import { NextRequest } from 'next/server';

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const error = request.nextUrl.searchParams.get('error');

  if (error || !code) {
    return new Response(`Spotify auth error: ${error ?? 'no code'}`, { status: 400 });
  }

  const creds = Buffer.from(
    `${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`
  ).toString('base64');

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${creds}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: 'http://127.0.0.1:3000/api/spotify/callback',
    }),
    cache: 'no-store',
  });

  if (!res.ok) {
    return new Response(`Token exchange failed: ${res.status}`, { status: 500 });
  }

  const data = await res.json();

  return new Response(
    `<html><body style="font-family:monospace;padding:2rem;background:#030712;color:#f9fafb">
      <h2>Refresh token</h2>
      <p>Add this to <code>.env.local</code> as <code>SPOTIFY_REFRESH_TOKEN</code>:</p>
      <textarea rows="3" style="width:100%;background:#111;color:#4ade80;padding:.5rem;border:1px solid #333;border-radius:4px" readonly>${data.refresh_token}</textarea>
      <p style="color:#6b7280;font-size:.875rem">Then restart the dev server. You can delete the /api/spotify/auth and /api/spotify/callback routes if you want.</p>
    </body></html>`,
    { headers: { 'Content-Type': 'text/html' } }
  );
}
