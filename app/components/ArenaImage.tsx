'use client';

import { useEffect, useState, useCallback } from 'react';
import { extractPalette } from '@/app/lib/palette';

type Block = { id: number; image: { square: { url: string } } };

const CHANNEL = 'gnd-game';
const PER = 100;

function applyPalette(url: string) {
  extractPalette(url).then(({ bg, c1, c2 }) => {
    const root = document.documentElement;
    root.style.setProperty('--p-bg', bg);
    root.style.setProperty('--p-c1', c1);
    root.style.setProperty('--p-c2', c2);
  }).catch(() => { /* CORS blocked — leave defaults */ });
}

export default function ArenaImage() {
  const [block, setBlock] = useState<Block | null>(null);

  const fetchRandom = useCallback(async () => {
    try {
      const channel = await (
        await fetch(`https://api.are.na/v2/channels/${CHANNEL}`)
      ).json();
      const totalPages = Math.max(1, Math.ceil((channel.length ?? PER) / PER));
      const page = 1 + Math.floor(Math.random() * totalPages);
      const res = await fetch(
        `https://api.are.na/v2/channels/${CHANNEL}/contents?per=${PER}&page=${page}`
      );
      const data = await res.json();
      const images: Block[] = (data.contents ?? []).filter(
        (b: Record<string, unknown>) =>
          (b.image as Block['image'] | undefined)?.square?.url
      );
      if (images.length === 0) return;
      const next = images[Math.floor(Math.random() * images.length)];
      setBlock(next);
      applyPalette(next.image.square.url);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    fetchRandom();
    const id = setInterval(fetchRandom, 5 * 60 * 1000);
    return () => clearInterval(id);
  }, [fetchRandom]);

  if (!block) return null;

  return (
    <button
      onClick={fetchRandom}
      className="block w-full h-full cursor-pointer"
      aria-label="Next image"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={block.image.square.url}
        alt=""
        className="w-full h-full object-cover"
      />
    </button>
  );
}
