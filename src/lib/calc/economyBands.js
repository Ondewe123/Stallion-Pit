// Factory and real-owner fuel-economy figures per car model, and which band a
// measured L/100km falls in. Pure, no React/Supabase.
//
// Figures come from third-party spec sites, not the makers' homologation sheets:
//   C180 (W202, manual): auto-data.net, autotrader.co.za; owners spritmonitor.de
//   Polo 9N 1.4 16V auto: cars-data.com, auto-abc.eu; owners auto-abc.eu, spritmonitor.de
//   Laguna Mk1 1.8 (F3P): auto-data.net (no urban figure found); owners autocentrum.pl
// green = at or under the combined figure, amber = up to the city (urban) figure,
// red = worse than city. Without a city figure there is no red band.

export const ECONOMY_SCALE = { min: 4, max: 14 }

const MODELS = [
  { match: { make: 'mercedes', model: 'c180' }, combined: 8.5, city: 10.6, highway: 6.3, owners: [9.5, 10.8] },
  { match: { make: 'volkswagen', model: 'polo', engine: 'bby' }, combined: 7.4, city: 10.2, highway: 5.8, owners: [8.1, 8.8] },
  { match: { make: 'renault', model: 'laguna', engine: 'f3p' }, combined: 8.5, city: null, highway: null, owners: [8.3, 12.5] },
]

const norm = (s) => String(s || '').toLowerCase()

export function economyFigures(vehicle) {
  if (!vehicle) return null
  const make = norm(vehicle.make), model = norm(vehicle.model), engine = norm(vehicle.engine_code)
  const hit = MODELS.find(({ match }) =>
    make.includes(match.make) && model.includes(match.model) && (!match.engine || engine === match.engine))
  return hit ? { combined: hit.combined, city: hit.city, highway: hit.highway, owners: hit.owners } : null
}

// 'green' | 'amber' | 'red' | null (no reading or no figures)
export function economyZone(lPer100, figures) {
  if (lPer100 == null || !figures) return null
  if (lPer100 <= figures.combined) return 'green'
  if (figures.city == null || lPer100 <= figures.city) return 'amber'
  return 'red'
}
