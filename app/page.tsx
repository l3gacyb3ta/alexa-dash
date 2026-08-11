import { getAuthor } from '@/app/lib/airtable';
import Clock from '@/app/components/Clock';
import SpotifyControls from '@/app/components/SpotifyControls';
import ArenaImage from '@/app/components/ArenaImage';
import LoudnessMeter from '@/app/components/LoudnessMeter';



const divider = { borderRight: '1px solid var(--p-c1)' };

export default async function Home() {
  const author = await getAuthor('Arcade Wise');

  if (!author) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-gray-950 text-gray-400 text-sm">
        Author not found.
      </div>
    );
  }


  return (
    <div
      style={{ backgroundColor: 'var(--p-bg)', transition: 'background-color 0.8s ease' }}
      className="flex flex-col h-screen w-screen overflow-hidden text-white"
    >
      {/* Header */}
      <header
        style={{
          backgroundColor: 'var(--p-c1)',
          transition: 'background-color 0.8s ease',
        }}
        className="flex items-center justify-between px-5 shrink-0 h-11"
      >
        <div className="flex items-baseline gap-2.5">
          <span style={{ color: 'var(--p-bg)' }} className="text-sm font-bold tracking-tight">{author.name}</span>
          <span style={{ color: 'var(--p-bg)', opacity: 0.6 }} className="text-xs font-medium">2026 Gap Year</span>
        </div>
        <div className="flex items-center gap-4">
          <LoudnessMeter invert />
          <Clock invert />
        </div>
      </header>

      {/* Stats grid */}
      <main className="flex flex-1 min-h-0">
        {/* Hours */}
        <div
          style={{ ...divider, backgroundColor: 'var(--p-bg)', transition: 'background-color 0.8s ease, border-color 0.8s ease' }}
          className="flex flex-col justify-center items-center flex-1 min-w-0 gap-1 px-4"
        >
          <div style={{ color: 'var(--p-c1)', transition: 'color 0.8s ease' }} className="text-5xl font-bold tabular-nums">
            {author.grantsThisMonth.toFixed(1)}
          </div>
          <div style={{ color: 'var(--p-c2)', transition: 'color 0.8s ease' }} className="text-xs uppercase tracking-widest">WPs this month</div>

          <div style={{ color: 'var(--p-c2)', transition: 'color 0.8s ease' }} className="text-xs uppercase tracking-widest mb-0.5 mt-3">All-time WPs</div>
          <div style={{ color: 'var(--p-c2)', transition: 'color 0.8s ease' }} className="text-3xl font-bold tabular-nums">
            {author.grantsTotal.toFixed(1)}
          </div>
        </div>

        {/* Are.na */}
        <div style={divider} className="aspect-square h-full shrink-0 overflow-hidden">
          <ArenaImage />
        </div>

        {/* Spotify */}
        <div
          style={{ backgroundColor: 'var(--p-bg)', transition: 'background-color 0.8s ease' }}
          className="flex flex-col justify-center flex-1 min-w-0 gap-4 px-5"
        >
          <SpotifyControls />
        </div>
      </main>
    </div>
  );
}
