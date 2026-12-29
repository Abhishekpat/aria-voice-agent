/** 134000 -> "02:14" */
export function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/** 940 -> "0.9 s" */
export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export const rupees = (value: number) => `₹${value.toLocaleString("en-IN")}`;

export const speedLabel = (speed: number) => `${speed.toFixed(2)}×`;

const time = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });

export const clockTime = (iso: string) => time.format(new Date(iso));

/** "Today, 7:42 pm" or "28 Dec, 7:42 pm" */
export function dateTime(iso: string): string {
  const date = new Date(iso);
  const isToday = date.toDateString() === new Date().toDateString();
  return `${isToday ? "Today" : day.format(date)}, ${time.format(date)}`;
}

export function callLength(startedAt: string, endedAt: string | null): string | null {
  return endedAt ? clock(Date.parse(endedAt) - Date.parse(startedAt)) : null;
}

/** Tells the browser to use Hindi letter shapes and a Hindi screen reader voice. */
export const languageOf = (text: string) => (/[\u0900-\u097F]/.test(text) ? "hi" : undefined);
