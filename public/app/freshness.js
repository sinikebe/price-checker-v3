// @ts-check
/* How recent a price is. A price never stops counting: its colour and a few words say how old it is.
 * No DOM here, so it can be tested on its own. */

/** @typedef {'today' | 'week' | 'month' | 'older'} Level */

const DAY = 86_400_000;

/**
 * Days between two moments as a calendar counts them: a price read last night was read yesterday.
 * @param {number} from @param {number} to
 */
function calendarDays(from, to) {
  const start = new Date(from).setHours(0, 0, 0, 0), end = new Date(to).setHours(0, 0, 0, 0);
  // Rounded, because a day has 23 or 25 hours when the clocks change.
  return Math.max(0, Math.round((end - start) / DAY));
}

/**
 * @param {string} at When the price was read, as an ISO date.
 * @param {number} [now]
 * @returns {{level: Level, label: string}}
 */
export function freshness(at, now = Date.now()) {
  const days = calendarDays(Date.parse(at), now);
  const level = days === 0 ? 'today' : days <= 7 ? 'week' : days <= 30 ? 'month' : 'older';
  const label = days === 0 ? 'aujourd’hui' : days === 1 ? 'hier' : days <= 60 ? `il y a ${days} jours`
    : days < 365 ? `il y a ${Math.floor(days / 30)} mois` : 'il y a plus d’un an';
  return { level, label };
}
