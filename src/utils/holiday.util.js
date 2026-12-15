const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const isCalendarDate = (value) => {
  const match = DATE_RE.exec(String(value || ""));
  if (!match) return false;
  const [, y, m, d] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return date.getUTCFullYear() === Number(y) && date.getUTCMonth() === Number(m) - 1 && date.getUTCDate() === Number(d);
};

export const dateOrdinal = (value) => {
  const [year, month, day] = value.split("-").map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86400000);
};

export const addCalendarDays = (value, days) => {
  const date = new Date((dateOrdinal(value) + days) * 86400000);
  return date.toISOString().slice(0, 10);
};

export const daysBetween = (from, to) => dateOrdinal(to) - dateOrdinal(from);
export const dayOfWeek = (value) => new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
export const applicabilityKey = (appliesTo, ids = []) => appliesTo === "all" ? "all" : [...new Set(ids.map(String))].sort().join(",");
