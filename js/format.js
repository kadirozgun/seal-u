// The car's replies as Turkish screen text.

const NONE = '–';
const known = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const percent = (value) => (known(value) ? `%${Math.round(value)}` : NONE);
const km = (value) => `${Math.round(value)} km`;

function lockText(doors) {
  if (doors?.overall !== 1 && doors?.overall !== 2) return '';
  const locked = doors.overall === 1 ? 'kilitli' : 'kilitli değil';
  return doors.scope === 'vehicle' ? locked.replace('k', 'K') : `Sürücü kapısı ${locked}`;
}

export function describeCar({ vehicle, place, range }) {
  const electric = vehicle?.battery?.rangeKm;
  const fuel = range?.halFuelRangeKm;
  const parts = [];
  if (known(electric)) parts.push(`elektrik ${km(electric)}`);
  if (known(fuel)) parts.push(`yakıt ${km(fuel)}`);
  const detail = parts.join(', ');
  const spot = place?.location ?? {};
  const located = spot.hasLocation === true && Number.isFinite(spot.lat) && Number.isFinite(spot.lng);
  return {
    state: { true: 'Araç açık', false: 'Park halinde' }[spot.accOn] ?? 'Durum bilinmiyor',
    lock: lockText(vehicle?.doors),
    battery: percent(vehicle?.battery?.soc),
    fuel: percent(range?.fuelPercent),
    range: known(electric) && known(fuel) ? km(electric + fuel) : NONE, // half a total would mislead
    rangeDetail: detail && detail[0].toUpperCase() + detail.slice(1),
    mapUrl: located ? `https://maps.apple.com/?ll=${spot.lat},${spot.lng}&q=Seal%20U` : null,
  };
}

/** Warnings only, newest first. Several rows about one recording count once. */
export function pickAlerts(rows, limit = 10) {
  const seen = new Set();
  return [...(rows ?? [])]
    .filter((row) => row.severity !== 'info')
    .sort((a, b) => b.ts - a.ts)
    .filter((row) => !row.url?.includes('file=') || (!seen.has(row.url) && seen.add(row.url)))
    .slice(0, limit);
}

export function formatTime(ms, now = Date.now()) {
  const date = new Date(ms);
  const time = date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === new Date(now).toDateString()) return time;
  return `${date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} ${time}`;
}
