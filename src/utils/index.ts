import { locale, t } from "../locales";
export function bytes(value: number) {
  const n = Math.max(0, Number(value) || 0);
  const i = Math.min(5, Math.floor(Math.log(Math.max(n, 1)) / Math.log(1024)));
  return (
    (n / 1024 ** i).toLocaleString(locale(), {
      maximumFractionDigits: i ? 1 : 0,
    }) +
    " " +
    ["B", "KiB", "MiB", "GiB", "TiB", "PiB"][i]
  );
}
export const date = (v?: number | null) =>
  v
    ? new Date(v * 1000).toLocaleDateString(locale(), {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";
export const days = (v: number) =>
  Math.max(0, Math.floor((Date.now() / 1000 - v) / 86400));
export const time = (v: number) =>
  [Math.floor(v / 60), Math.floor(v % 60)]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
export const colors: Record<string, string> = {
  image: "#a78bfa",
  video: "#67a7fb",
  document: "#40cfaf",
  audio: "#f0ae67",
  code: "#f289a5",
  archive: "#818cf8",
  other: "#8490a4",
  folder: "#9b87ea",
};
export const base = (v: string) => v.split("/").pop() || v;
export const factors = () => [
  t("Без изменений", "Без змін", "Unmodified"),
  t("В загрузках", "У завантаженнях", "In downloads"),
  t("Есть копии", "Є копії", "Duplicates"),
  t("Временный", "Тимчасовий", "Temporary"),
  t("Возраст", "Вік", "Age"),
  t("Новая версия", "Нова версія", "Newer version"),
  t("Загрузка завершена¹", "Завантаження завершено¹", "Likely complete¹"),
  t("Ваши решения", "Ваші рішення", "Your choices"),
  t("Недавний доступ", "Нещодавній доступ", "Recent access"),
];
export function direction(x: number, y: number, threshold: number) {
  if (Math.max(Math.abs(x), Math.abs(y)) < threshold) return "";
  return Math.abs(x) > Math.abs(y)
    ? x < 0
      ? "left"
      : "right"
    : y < 0
      ? "up"
      : "down";
}
export const bindings: Record<string, string> = {
  left: "pending",
  right: "keep",
  up: "favorite",
  down: "later",
};
export function forecast(
  samples: { at: number; free: number; capacity: number }[],
) {
  if (samples.length < 5) return null;
  const first = samples[0],
    last = samples.at(-1)!;
  const span = (last.at - first.at) / 86400,
    loss = first.free - last.free;
  if (
    span < 28 ||
    loss <= 0 ||
    samples.some((s) => s.capacity !== first.capacity)
  )
    return null;
  return Math.ceil((last.free * span) / loss);
}
