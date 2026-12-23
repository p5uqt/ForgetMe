import { lazy, Suspense, useState } from "react";
import {
  ArrowRight,
  Layers3,
  Folder,
  ArrowUpRight,
  HardDrive,
  Sparkles,
  Timer,
  CalendarDays,
} from "lucide-react";
import { t, kinds, actions } from "../locales";
import { go, useApp } from "../stores/app";
import { useQuery } from "../hooks/query";
import { bytes, colors, date, base, forecast, time } from "../utils";
import { FileRow, Empty } from "../components/Common";
import type { Item } from "../types";
import { start } from "./Review";
const Chart = lazy(() => import("../components/Chart"));
export type Log = {
  id: number;
  action: string;
  path: string;
  size: number;
  at: number;
  undone: number;
  restorable: number;
};
type Group = { kind: string; n: number; bytes: number };
type Sample = {
  at: number;
  capacity: number;
  free: number;
  downloads: number;
  groups_json: string;
};
export type Stats = {
  bytes: number;
  n: number;
  allocated: number;
  forgotten: number;
  oldDownloads: number;
  downloadBytes: number;
  duplicates: { n: number; bytes: number };
  disks: { free: number; total: number; devices: string[] };
  actions: { kept: number; trashed: number; bytes: number; seen: number };
  sessions: { n: number; seconds: number };
  dirs: { id: number; display: string; size: number }[];
  kinds: Group[];
  samples: Sample[];
  daily?: Item;
  recent: Item[];
  history: Log[];
  arrivals: { month: string; n: number }[];
  months: { month: string; n: number; bytes: number }[];
  ages: { bucket: number; n: number }[];
  last?: { at: number; errors: number; scope: string; elapsed: number };
};
export function EventRow({ log }: { log: Log }) {
  return (
    <div className="event row">
      <div className="grow">
        <b>{log.undone ? actions().undo : actions()[log.action]}</b>
        <small className="clip block" title={log.path}>
          {log.path}
        </small>
      </div>
      <small>{bytes(log.size)}</small>
      <small>{date(log.at)}</small>
    </div>
  );
}
function Trend({
  samples,
  downloads = false,
}: {
  samples: Sample[];
  downloads?: boolean;
}) {
  const series = samples.map((s) => [
    s.at * 1000,
    downloads ? s.downloads : s.capacity - s.free,
  ]);
  return samples.length < 2 ? (
    <Empty>
      {t(
        "Для графика нужны два сканирования",
        "Для графіка потрібні два сканування",
        "Scan twice to see the trend",
      )}
    </Empty>
  ) : (
    <Suspense>
      <Chart
        option={{
          grid: { top: 22, left: 8, right: 24, bottom: 10, containLabel: true },
          tooltip: {
            trigger: "axis",
            renderMode: "richText",
            valueFormatter: bytes,
          },
          xAxis: { type: "time", splitNumber: 4, axisLine: { show: false } },
          yAxis: {
            type: "value",
            scale: true,
            splitNumber: 3,
            axisLabel: { formatter: bytes },
            splitLine: { lineStyle: { color: "#80889a24" } },
          },
          series: [
            {
              type: "line",
              data: series,
              smooth: 0.24,
              symbolSize: 6,
              itemStyle: { color: "#a78bfa" },
              areaStyle: { opacity: 0.1 },
            },
          ],
        }}
      />
    </Suspense>
  );
}
function Metrics({ items }: { items: [string, string | number][] }) {
  return (
    <div className="metrics">
      {items.map(([label, n]) => (
        <div key={label}>
          <small>{label}</small>
          <strong>{n}</strong>
        </div>
      ))}
    </div>
  );
}
export function Dashboard({ stats = false }: { stats?: boolean }) {
  const [days, change] = useState(stats ? 30 : 0);
  const data = useQuery<Stats>("stats", { days }),
    boot = useApp((s) => s.boot!);
  if (!data) return <progress />;
  const { disks, duplicates, kinds: groups, actions: a, sessions, dirs } = data;
  const samples = [...data.samples].reverse(),
    first = samples[0],
    last = samples.at(-1),
    pred = forecast(samples);
  const used = disks.total - disks.free;
  const growth = (g: Group) =>
    g.bytes -
    ((JSON.parse(first?.groups_json || "[]") as Group[]).find(
      (k) => g.kind === k.kind,
    )?.bytes || 0);
  const session = boot.session;
  return (
    <div className="stack dashboard">
      {data.last && (
        <small className="lastScan">
          {t("Последнее сканирование", "Останнє сканування", "Last scan")} ·{" "}
          {date(data.last.at)} · {data.last.elapsed.toFixed(2)} s
        </small>
      )}
      {data.last &&
        (data.last.errors > 0 ||
          data.last.scope !== JSON.stringify(boot.settings.roots)) && (
          <p className="warning">
            {t(
              "Проверьте папки и повторите сканирование. Пропущено с ошибками",
              "Перевірте теки й повторіть сканування. Помилок",
              "Check folders and rescan. Errors",
            )}{" "}
            · {data.last.errors}
          </p>
        )}
      {stats ? (
        <>
          <div className="row spread">
            <h2>{t("История разбора", "Історія розбору", "Review history")}</h2>
            <div className="row compact">
              {[7, 30, 90, 365, 0].map((d) => (
                <button
                  className={days === d ? "active" : ""}
                  key={d}
                  onClick={() => change(d)}
                >
                  {d
                    ? d + " " + t("дн.", "дн.", "d")
                    : t("Всё время", "Весь час", "All time")}
                </button>
              ))}
            </div>
          </div>
          <Metrics
            items={[
              [t("Просмотрено", "Переглянуто", "Reviewed"), a.seen],
              [t("Оставлено", "Залишено", "Kept"), a.kept],
              [
                t("В корзину", "До кошика", "Trashed"),
                a.trashed + " · " + bytes(a.bytes),
              ],
              [
                t("Сессии", "Сесії", "Sessions"),
                sessions.n + " · " + time(sessions.seconds),
              ],
            ]}
          />
        </>
      ) : (
        <>
          <div className="hero row spread">
            <div className="row">
              <div className="heroIcon">
                <Layers3 />
              </div>
              <div>
                <h2>
                  {session.id
                    ? t(
                        "Продолжить сессию",
                        "Продовжити сесію",
                        "Resume session",
                      )
                    : t("Разбор файлов", "Розбір файлів", "File review")}
                </h2>
                <p>
                  {session.id
                    ? session.left + " " + t("в очереди", "у черзі", "in queue")
                    : t(
                        "Просматривайте файлы по одному и решайте, что оставить.",
                        "Переглядайте файли по одному й вирішуйте, що залишити.",
                        "Review files one by one and decide what to keep.",
                      )}
                </p>
              </div>
            </div>
            <div className="row">
              <button
                title={t("Режимы разбора", "Режими розбору", "Review modes")}
                onClick={() => go("review")}
              >
                <Timer />
              </button>
              <button
                className="primary"
                disabled={!!boot.progress.stage || (!data.n && !session.id)}
                onClick={() => (session.id ? go("review") : start())}
              >
                {session.id
                  ? t("Продолжить", "Продовжити", "Resume")
                  : t("Начать разбор", "Почати розбір", "Start review")}
                <ArrowRight />
              </button>
            </div>
          </div>
          <Metrics
            items={[
              [t("В индексе", "В індексі", "Indexed"), data.n.toLocaleString()],
              [t("Забытые файлы", "Забуті файли", "Forgotten"), data.forgotten],
              [t("Лишние копии", "Зайві копії", "Extra copies"), duplicates.n],
              [
                t(
                  "Экономия на копиях ≈",
                  "Економія на копіях ≈",
                  "Est. duplicate savings",
                ),
                bytes(duplicates.bytes),
              ],
            ]}
          />
        </>
      )}
      <div className="grid2">
        <section className="panel stack">
          <div className="row spread">
            <h2 className="row">
              <HardDrive />
              {t("Хранилище", "Сховище", "Storage")}
            </h2>
            <button className="accent" onClick={() => go("map")}>
              <ArrowUpRight />
            </button>
          </div>
          <div>
            <strong className="big">{bytes(used)}</strong>{" "}
            <small>
              / {bytes(disks.total)} · {t("Свободно", "Вільно", "Free")}{" "}
              {bytes(disks.free)}
            </small>
          </div>
          <progress value={used} max={disks.total || 1} />
          <div className="row spread">
            <small>
              {t("В выбранных папках", "У вибраних теках", "Selected folders")}
            </small>
            <b>{bytes(data.bytes)}</b>
          </div>
          <div className="segments">
            {groups.map((g) => (
              <div
                key={g.kind}
                title={kinds()[g.kind] + " · " + bytes(g.bytes)}
                style={{ background: colors[g.kind], flex: g.bytes }}
              />
            ))}
          </div>
          <div className="legend">
            {groups.map((g) => (
              <button
                key={g.kind}
                onClick={() => go("files", { kind: g.kind })}
              >
                <i style={{ background: colors[g.kind] }} />
                {kinds()[g.kind]}
                <small>{bytes(g.bytes)}</small>
              </button>
            ))}
          </div>
          <small>
            {t("Выделено на диске", "Виділено на диску", "Allocated")} ·{" "}
            {bytes(data.allocated)}
          </small>
        </section>
        <section className="panel stack">
          <h2>{t("Занятое пространство", "Зайнятий простір", "Used space")}</h2>
          <Trend samples={samples} />
          <small>
            {last && samples.length >= 2 && last.capacity === first.capacity
              ? t(
                  "Изменение свободного места",
                  "Зміна вільного місця",
                  "Free space change",
                ) +
                " " +
                (last.free >= first.free ? "+" : "−") +
                bytes(Math.abs(last.free - first.free))
              : t(
                  "Недостаточно измерений",
                  "Недостатньо вимірювань",
                  "Insufficient measurements",
                )}
          </small>
          <small>
            {t("Отправлено в корзину", "Надіслано до кошика", "Sent to trash")}{" "}
            · {bytes(a.bytes)} ·{" "}
            {t(
              "Не равно освобождённому месту",
              "Не дорівнює звільненому місцю",
              "Space freed is unknown",
            )}
          </small>
        </section>
      </div>
      {stats && (
        <div className="panel stack">
          <h2>
            {t(
              "Новые записи индекса по месяцам",
              "Нові записи індексу за місяцями",
              "New index entries by month",
            )}
          </h2>
          <p>
            {t(
              "С первого повторного сканирования. Изменённые файлы учитываются заново.",
              "Від повторного сканування. Змінені файли враховуються повторно.",
              "From the second scan. Changed files are counted again.",
            )}
          </p>
          <div className="row wrap">
            {data.arrivals.map((m) => (
              <span className="tag" key={m.month}>
                {m.month} · {m.n}
              </span>
            ))}
          </div>
        </div>
      )}
      {stats ? (
        <div className="grid2">
          <section className="panel stack">
            <h2>
              {t(
                "Возраст по дате изменения",
                "Вік за датою зміни",
                "Age by modification",
              )}
            </h2>
            {["< 30 d", "30–180 d", "180–365 d", "1–3 y", "3 y +"].map(
              (label, i) => {
                const n = data.ages.find((v) => v.bucket === i)?.n || 0;
                return (
                  <div className="row" key={label}>
                    <small className="w-24">{label}</small>
                    <progress className="grow" value={n} max={data.n || 1} />
                    {n}
                  </div>
                );
              },
            )}
            <h3>
              {t(
                "Прогноз заполнения",
                "Прогноз заповнення",
                "Estimated time to full",
              )}
            </h3>
            <small>
              {pred
                ? pred + " " + t("дней", "днів", "days")
                : t(
                    "Нужны рост и 5 замеров за 28 дней",
                    "Потрібне зростання та 5 вимірів за 28 днів",
                    "Requires growth and 5 samples over 28 days",
                  )}
            </small>
          </section>
          <section className="panel stack">
            <h2>
              {t("Объём загрузок", "Обсяг завантажень", "Downloads size")}
            </h2>
            <Trend samples={samples} downloads />
            {samples.length > 1 &&
              groups
                .filter((g) => growth(g) > 0)
                .sort((a, b) => growth(b) - growth(a))
                .map((g) => (
                  <small key={g.kind}>
                    {kinds()[g.kind]} +{bytes(growth(g))}
                  </small>
                ))}
          </section>
        </div>
      ) : (
        <section className="panel stack">
          <h2 className="row">
            <Sparkles className="accent" />
            {t("Рекомендации", "Рекомендації", "Recommendations")}
          </h2>
          <div className="row wrap">
            {data.oldDownloads > 0 && (
              <button
                className="soft"
                onClick={() => go("files", { collection: "oldDownloads" })}
              >
                {t(
                  "Загрузки старше года",
                  "Завантаження старші за рік",
                  "Downloads over 1 year old",
                )}{" "}
                · {bytes(data.downloadBytes)}
              </button>
            )}
            {duplicates.n > 0 && (
              <button className="bordered" onClick={() => go("duplicates")}>
                {t("Проверить копии", "Перевірити копії", "Review duplicates")}{" "}
                · {duplicates.n}
              </button>
            )}
            {data.forgotten > 0 && (
              <button className="bordered" onClick={() => go("forgotten")}>
                Forget Score ≥ 50 · {data.forgotten}
              </button>
            )}
            {!data.oldDownloads && !duplicates.n && !data.forgotten && (
              <small>
                {t(
                  "Пока нет рекомендаций",
                  "Поки немає рекомендацій",
                  "No recommendations yet",
                )}
              </small>
            )}
          </div>
          {data.daily && (
            <>
              <small className="row">
                <CalendarDays />
                {t("Файл дня", "Файл дня", "File of the day")}
              </small>
              <FileRow item={data.daily} />
            </>
          )}
        </section>
      )}
      <div className="grid2">
        <section className="panel">
          <h2>{t("Крупнейшие папки", "Найбільші теки", "Largest folders")}</h2>
          {dirs.map((d) => (
            <button
              className="dir"
              key={d.id}
              title={d.display}
              onClick={() => go("map", { dir: d.id })}
            >
              <Folder />
              <span className="grow clip text-left">{base(d.display)}</span>
              {bytes(d.size)}
            </button>
          ))}
        </section>
        <section className="panel">
          <h2>{t("Последние действия", "Останні дії", "Recent activity")}</h2>
          {data.history.length ? (
            data.history.map((h) => <EventRow key={h.id} log={h} />)
          ) : (
            <Empty>
              {t("История пуста", "Історія порожня", "No activity yet")}
            </Empty>
          )}
        </section>
      </div>
      {data.recent.length > 0 && (
        <section className="panel">
          <h2>
            {t("Недавно найденные", "Нещодавно знайдені", "Recently found")}
          </h2>
          {data.recent.map((f) => (
            <FileRow key={f.id} item={f} />
          ))}
        </section>
      )}
    </div>
  );
}
