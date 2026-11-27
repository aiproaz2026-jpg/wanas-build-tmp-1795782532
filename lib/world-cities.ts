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
