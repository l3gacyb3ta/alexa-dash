export type Author = {
  id: string;
  name: string;
  trustLevel: string;
  grantsThisMonth: number;
  grantsTotal: number;
  usdGranted: number;
  programsThisMonth: string[];
  currentProgramIds: string[];
  slackUrl: string;
};

export type Program = {
  id: string;
  name: string;
  activeThisMonth: boolean;
  coRunners: { id: string; name: string }[];
};

const AUTHOR_FIELDS = [
  'Name',
  'Unified Trust Level',
  'Weighted Grants This Month',
  'Weighted Grants–Total',
  'USD for Weighted Grants',
  'YSWS Programs This Month',
  'Current YSWS Programs',
  'Slack URL',
];

const PROGRAM_FIELDS = [
  'Name',
  'Current Owners',
  'Weighted Projects This Month',
];

async function airtableFetch(path: string): Promise<{ records: Record<string, unknown>[] }> {
  const res = await fetch(
    `https://api.airtable.com/v0/${process.env.AIRTABLE_BASE}/${path}`,
    {
      headers: { Authorization: `Bearer ${process.env.AIRTABLE_KEY}` },
      next: { revalidate: 120 },
    }
  );
  if (!res.ok) throw new Error(`Airtable ${res.status}: ${await res.text()}`);
  return res.json();
}

function recordIdFilter(ids: string[]): string {
  return encodeURIComponent(`OR(${ids.map((id) => `RECORD_ID()="${id}"`).join(',')})`);
}

export async function getAuthor(name: string): Promise<Author | null> {
  const table = process.env.AIRTABLE_TABLE ?? 'YSWS Authors';
  const qs = AUTHOR_FIELDS.map((f) => `fields[]=${encodeURIComponent(f)}`).join('&');
  const formula = encodeURIComponent(`{Name}="${name}"`);
  const data = await airtableFetch(
    `${encodeURIComponent(table)}?${qs}&filterByFormula=${formula}&maxRecords=1`
  );
  const r = data.records?.[0];
  if (!r) return null;
  const f = r.fields as Record<string, unknown>;
  return {
    id: r.id as string,
    name: (f['Name'] as string) ?? 'Unknown',
    trustLevel: (f['Unified Trust Level'] as string) ?? 'Unknown',
    grantsThisMonth: (f['Weighted Grants This Month'] as number) ?? 0,
    grantsTotal: (f['Weighted Grants–Total'] as number) ?? 0,
    usdGranted: (f['USD for Weighted Grants'] as number) ?? 0,
    programsThisMonth: (f['YSWS Programs This Month'] as string[]) ?? [],
    currentProgramIds: (f['Current YSWS Programs'] as string[]) ?? [],
    slackUrl: (f['Slack URL'] as string) ?? '',
  };
}

export async function getPrograms(
  authorId: string,
  programIds: string[]
): Promise<Program[]> {
  if (programIds.length === 0) return [];

  const qs = PROGRAM_FIELDS.map((f) => `fields[]=${encodeURIComponent(f)}`).join('&');
  const progData = await airtableFetch(
    `YSWS%20Programs?${qs}&filterByFormula=${recordIdFilter(programIds)}`
  );

  // Collect other owner IDs across all programs
  const otherOwnerIds = new Set<string>();
  const rawPrograms = progData.records.map((r) => {
    const f = r.fields as Record<string, unknown>;
    const owners = (f['Current Owners'] as string[]) ?? [];
    const others = owners.filter((id) => id !== authorId);
    others.forEach((id) => otherOwnerIds.add(id));
    return {
      id: r.id as string,
      name: (f['Name'] as string) ?? 'Unknown',
      activeThisMonth: ((f['Weighted Projects This Month'] as number) ?? 0) > 0,
      otherOwnerIds: others,
    };
  });

  // Batch-fetch co-runner names if needed
  const nameById: Record<string, string> = {};
  if (otherOwnerIds.size > 0) {
    const table = process.env.AIRTABLE_TABLE ?? 'YSWS Authors';
    const authorData = await airtableFetch(
      `${encodeURIComponent(table)}?fields[]=Name&filterByFormula=${recordIdFilter([...otherOwnerIds])}`
    );
    for (const r of authorData.records) {
      const f = r.fields as Record<string, unknown>;
      nameById[r.id as string] = (f['Name'] as string) ?? 'Unknown';
    }
  }

  return rawPrograms.map((p) => ({
    id: p.id,
    name: p.name,
    activeThisMonth: p.activeThisMonth,
    coRunners: p.otherOwnerIds.map((id) => ({ id, name: nameById[id] ?? 'Unknown' })),
  }));
}
