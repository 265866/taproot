const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * When a date may gain or lose its year: somewhere on earth a year ends within the hours around it in
 * UTC, on a quarter of an hour. Otherwise an hour from now.
 */
export function dateChange(now: number): number {
  const year = new Date(now).getUTCFullYear();
  const isNear = [year, year + 1].some((one) => Math.abs(Date.UTC(one, 0, 1) - now) < 15 * HOUR);
  return isNear ? (Math.floor(now / (15 * MINUTE)) + 1) * 15 * MINUTE : now + HOUR;
}

/**
 * The first moment after `now` at which `formatAge(at, now)` may read differently. Once an age
 * counts minutes it changes on the half minute, so that a table full of them wakes the page once.
 */
export function ageChange(at: number, now: number): number {
  const past = now - at;
  if (past >= -2 * SECOND && past < 5 * SECOND) return at + 5 * SECOND;
  const size = Math.abs(past);
  const unit = size < MINUTE ? SECOND : size < HOUR ? MINUTE : size < DAY ? HOUR : DAY;
  const count = Math.floor(size / unit);
  const change = past > 0 ? at + (count + 1) * unit : at - count * unit + 1;
  // The last minute before a moment starts on time.
  if (unit === SECOND || (past < 0 && unit === MINUTE && count === 1)) return change;
  return Math.ceil(change / (30 * SECOND)) * 30 * SECOND;
}
