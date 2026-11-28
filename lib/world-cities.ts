/** World city search for prayer times. Free Open-Meteo geocoding (no key). Needs internet only while searching. */
export type WorldCity = { name: string; country: string; countryCode: string; lat: number; lng: number; timezone: string; admin?: string };

export async function searchWorldCities(q: string, language: "ar" | "en" = "ar"): Promise<WorldCity[]> {
  const name = q.trim();
  if (name.length < 2) return [];
  try {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=12&language=${language}&format=json`);
    if (!r.ok) return [];
    const j = (await r.json()) as { results?: { name: string; country?: string; country_code?: string; latitude: number; longitude: number; timezone?: string; admin1?: string }[] };
    return (j.results ?? []).filter((x) => x.timezone).map((x) => ({ name: x.name, country: x.country ?? "", countryCode: x.country_code ?? "", lat: x.latitude, lng: x.longitude, timezone: x.timezone as string, admin: x.admin1 }));
  } catch { return []; }
}

const norm = (s: string) => s.toLowerCase().replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/\s+/g, " ").trim();

type Row = [string, string, string, string, number, number, string, 0 | 1];
let cache: { row: Row; key: string }[] | null = null;
function data() {
  if (!cache) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const raw = (require("./world-cities-data") as { WORLD_CITIES_RAW: Row[] }).WORLD_CITIES_RAW;
    cache = raw.map((row) => ({ row, key: norm(`${row[0]} ${row[1]} ${row[2]}`) }));
  }
  return cache;
}
const toCity = (r: Row): WorldCity => ({ name: r[0], country: r[2], countryCode: r[3], lat: r[4], lng: r[5], timezone: r[6] });

/** بحث محلي (من غير نت) في كل العواصم والمدن الكبيرة، بالعربي أو الإنجليزي أو اسم البلد. */
export function searchBundledCities(q: string, limit = 40): WorldCity[] {
  const n = norm(q);
  if (n.length < 1) return [];
  const starts: Row[] = [], has: Row[] = [];
  for (const { row, key } of data()) {
    if (norm(row[0]).startsWith(n) || norm(row[1]).startsWith(n)) starts.push(row);
    else if (key.includes(n)) has.push(row);
  }
  return [...starts, ...has].slice(0, limit).map(toCity);
}

/** كل العواصم، مرتبة بالبلد. */
export function allCapitals(): WorldCity[] {
  return data().filter((d) => d.row[7] === 1).map((d) => toCity(d.row)).sort((a, b) => a.country.localeCompare(b.country, "ar") || a.name.localeCompare(b.name, "ar"));
}
