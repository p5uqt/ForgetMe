import { useState, useEffect } from "react";
import {
  Maximize2,
  ExternalLink,
  CalendarClock,
  ChevronRight,
  ChevronLeft,
} from "lucide-react";
import { Glyph, Actions, Path, Modal, decide, open } from "./Common";
import { set, useApp } from "../stores/app";
import { api } from "../services/api";
import type { Item } from "../types";
import { bytes, date, days, factors } from "../utils";
import { kinds, t } from "../locales";
import hljs from "highlight.js/lib/common";
import toml from "highlight.js/lib/languages/ini";
import "highlight.js/styles/github-dark.css";
hljs.registerLanguage("toml", toml);
type Content = {
  text?: string;
  src?: string;
  audio?: string;
  meta?: { duration?: string; tags?: Record<string, string> };
  error?: string;
};
export function Media({ item, full = false }: { item: Item; full?: boolean }) {
  const [at, seek] = useState(0),
    [data, put] = useState<Content>();
  useEffect(() => {
    let alive = true;
    put(undefined);
    const timer = setTimeout(
      () =>
        api<Content>("preview", { id: item.id, at })
          .then((v) => {
            if (alive) put(v);
          })
          .catch((e) => {
            if (alive) put({ error: String(e) });
          }),
      90,
    );
    return () => {
      clearTimeout(timer);
      alive = false;
    };
  }, [item.id, at]);
  const language = hljs.getLanguage(item.ext) ? item.ext : "";
  const duration = Number(data?.meta?.duration || 0);
  return (
    <div className={"media " + (full ? "expanded" : "")}>
      <div className="viewer">
        {data?.src ? (
          <img src={data.src} draggable={false} />
        ) : data?.text !== undefined ? (
          <pre>
            {language && item.kind === "code" && data.text.length < 32000 ? (
              <code
                dangerouslySetInnerHTML={{
                  __html: hljs.highlight(data.text, { language }).value,
                }}
              />
            ) : (
              data.text
            )}
          </pre>
        ) : (
          <div className="stack items-center">
            <Glyph kind={item.kind} large />
            <b>{item.ext.toUpperCase() || kinds()[item.kind]}</b>
            {data?.error && (
              <small className="path">
                {t(
                  "Предпросмотр недоступен",
                  "Перегляд недоступний",
                  "Preview unavailable",
                )}{" "}
                · {data.error}
              </small>
            )}
          </div>
        )}
      </div>
      {item.kind === "audio" && data?.audio && (
        <>
          <small>
            {Object.values(data.meta?.tags || {}).join(" · ")}{" "}
            {duration > 0 && Math.round(duration) + " s"}
          </small>
          <audio key={at} controls src={data.audio} />
        </>
      )}
      {full && item.kind === "video" && duration > 1 && (
        <div className="row">
          {[0, 0.25, 0.5, 0.75].map((n) => (
            <button
              key={n}
              className={at === Math.floor(n * duration) ? "active" : ""}
              onClick={() => seek(Math.floor(n * duration))}
            >
              {Math.floor(n * duration)} s
            </button>
          ))}
        </div>
      )}
      {full && (item.ext === "pdf" || item.kind === "audio") && (
        <div className="row">
          <button
            disabled={at === 0}
            onClick={() => seek(at - (item.ext === "pdf" ? 1 : 60))}
          >
            <ChevronLeft />
          </button>
          {item.ext === "pdf" ? at + 1 : at + " s"}
          <button
            disabled={
              !!data?.error || (item.kind === "audio" && at + 60 >= duration)
            }
            onClick={() => seek(at + (item.ext === "pdf" ? 1 : 60))}
          >
            <ChevronRight />
          </button>
        </div>
      )}
      {!full && (
        <button
          title="Space"
          className="expand"
          onClick={() => set({ preview: item })}
        >
          <Maximize2 />
        </button>
      )}
    </div>
  );
}
export function Info({ item, full = false }: { item: Item; full?: boolean }) {
  const scores = JSON.parse(item.factors) as number[];
  const bands = [
    t("Актуальный", "Актуальний", "Current"),
    t("Редко меняется", "Рідко змінюється", "Rarely changed"),
    t("Возможно забыт", "Можливо забутий", "Possibly forgotten"),
    t("Вероятно забыт", "Ймовірно забутий", "Likely forgotten"),
    t("Проверить в первую очередь", "Перевірити першочергово", "High priority"),
  ];
  const band =
    bands[[30, 50, 70, 90].filter((min) => item.score >= min).length];
  return (
    <div className="info stack">
      <div className="row spread">
        <h2 className={full ? "path" : "clip"} title={item.name}>
          {item.name}
        </h2>
        <span className="tag shrink-0" title={band}>
          {item.score}/100
        </span>
      </div>
      <Path item={item} />
      <div className="row wrap meta">
        <b>{bytes(item.size)}</b>
        <span>
          {kinds()[item.kind]} · {item.ext.toUpperCase() || "—"}
        </span>
        <span>
          {t("Изменён", "Змінено", "Modified")} {date(item.modified)}
        </span>
        <span>
          {t("Копии", "Копії", "Copies")} +{item.copies}
        </span>
      </div>
      {item.until && item.until > Date.now() / 1000 ? (
        <small>
          {t("Вернётся", "Повернеться", "Due")} · {date(item.until)}
        </small>
      ) : null}
      <div className="reason">
        {t("Дней без изменений", "Днів без змін", "Days since last change")} ·{" "}
        {days(item.modified)}{" "}
        {item.copies > 0 &&
          " · " +
            t(
              "Найдена идентичная копия",
              "Знайдено ідентичну копію",
              "Identical copy found",
            )}
      </div>
      {full && (
        <>
          <p>
            {t("Создан", "Створено", "Created")} {date(item.created)} ·{" "}
            {t("Возраст, дней", "Вік, днів", "Age in days")}{" "}
            {item.created ? days(item.created) : "—"}
            <br />
            {t("Выделено на диске", "Виділено на диску", "Allocated")}{" "}
            {bytes(item.allocated)} ·{" "}
            {t("Оценка экономии", "Оцінка економії", "Estimated savings")} ≤{" "}
            {bytes(item.links > 1 ? 0 : item.allocated)}
          </p>
          <div>
            <h3>Forget Score · {band}</h3>
            <div className="row wrap mt-2">
              {scores.map(
                (n, i) =>
                  n !== 0 && (
                    <span key={i} className="tag">
                      {factors()[i]} {n > 0 ? "+" : ""}
                      {n}
                    </span>
                  ),
              )}
            </div>
          </div>
          <small>
            {item.accessed
              ? t("Последний доступ", "Останній доступ", "Last access") +
                " · " +
                date(item.accessed)
              : t(
                  "Время доступа ненадёжно",
                  "Час доступу ненадійний",
                  "Access time unreliable",
                )}
          </small>
          <small>
            {t(
              "Дата доступа не доказывает открытие человеком. ¹ Загрузка считается завершённой по расширению. Снимки, сжатие и общие блоки влияют на экономию.",
              "Дата доступу не доводить відкриття людиною. ¹ Завершення визначено за розширенням. Знімки, стиснення та спільні блоки впливають на економію.",
              "Access does not imply a user opened the file. ¹ Completion inferred from extension. Snapshots, shared blocks and compression affect savings.",
            )}
          </small>
        </>
      )}
    </div>
  );
}
export function Preview({ item }: { item: Item }) {
  const [when, change] = useState("");
  const busy = useApp((s) => !!s.boot?.progress.stage);
  return (
    <Modal close={() => set({ preview: undefined })} wide>
      <div className="previewGrid">
        <Media item={item} full />
        <Info item={item} full />
      </div>
      <div className="row wrap spread">
        <Actions item={item} full />
        <button className="bordered" onClick={() => open(item.id, "file")}>
          <ExternalLink />
          {t("Открыть", "Відкрити", "Open")}
        </button>
      </div>
      {!item.action && (
        <div className="row">
          <input
            type="date"
            value={when}
            onChange={(e) => change(e.target.value)}
          />
          <button
            disabled={
              busy || !(new Date(when + "T00:00").getTime() > Date.now())
            }
            onClick={() =>
              decide(
                item,
                "capsule",
                new Date(when + "T00:00").getTime() / 1000,
              )
            }
          >
            <CalendarClock />
            {t("Отложить до даты", "Відкласти до дати", "Defer until date")}
          </button>
        </div>
      )}
    </Modal>
  );
}
