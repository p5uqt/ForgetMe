import { useEffect, useState } from "react";
import {
  Pause,
  Play,
  X,
  FolderPlus,
  ShieldCheck,
  ScanLine,
  Check,
  ArrowRight,
  Folder,
  HardDrive,
  Layers3,
  LockKeyhole,
} from "lucide-react";
import { Brand } from "../layouts/Nav";
import { api } from "../services/api";
import { useApp, set, mutate, save, refresh, notify } from "../stores/app";
import { t } from "../locales";
import { bytes, time } from "../utils";
import type { Settings, Progress } from "../types";
export function Roots({
  s,
  update,
  exclude = false,
}: {
  s: Settings;
  update: (s: Settings) => void;
  exclude?: boolean;
}) {
  const suggestions = useApp((v) => v.boot!.suggestions);
  const key = exclude ? "excluded" : "roots";
  const toggle = (p: string) => {
    if (p)
      update({
        ...s,
        external: s.external || (!exclude && suggestions.mounts.includes(p)),
        [key]: s[key].includes(p)
          ? s[key].filter((v) => p !== v)
          : [...s[key], p],
      });
  };
  return (
    <>
      <div className="folders">
        {[
          ...new Set([
            ...(exclude ? [] : [...suggestions.roots, ...suggestions.mounts]),
            ...s[key],
          ]),
        ].map((p) => {
          const chosen = s[key].includes(p),
            Icon = suggestions.mounts.includes(p) ? HardDrive : Folder;
          return (
            <button
              title={p}
              key={p}
              className={chosen ? "active" : "bordered"}
              onClick={() => toggle(p)}
            >
              <Icon />
              <span className="clip grow text-left">{p}</span>
              {chosen && <Check />}
            </button>
          );
        })}
      </div>
      <button
        className="soft"
        onClick={async () => {
          const p = await api<string | null>("pick", { lang: s.ui.lang });
          if (p && !s[key].includes(p)) toggle(p);
        }}
      >
        <FolderPlus />
        {exclude
          ? t("Исключить папку", "Виключити теку", "Exclude folder")
          : t("Добавить папку", "Додати теку", "Add folder")}
      </button>
    </>
  );
}
export function Onboarding() {
  const { boot, setup } = useApp();
  const [s, update] = useState(boot!.settings);
  const next = async () => {
    if (setup < 3) set({ setup: setup + 1 });
    else {
      await save(s);
      await mutate("scan");
    }
  };
  return (
    <div className="welcome">
      <div className="intro">
        <div className="row spread">
          <Brand />
          <small>{setup} / 3</small>
        </div>
        {setup === 1 ? (
          <>
            <div className="art">
              <div className="orbit" />
              <div className="orbit inner" />
              <div className="paper p1">
                <Layers3 />
              </div>
              <div className="paper p2">
                <ShieldCheck />
              </div>
              <div className="paper mainlogo">
                <img src="/logo.svg" />
              </div>
            </div>
            <h1>
              {t(
                "Вспомните, что хранится на диске",
                "Згадайте, що зберігається на диску",
                "Rediscover what’s on your disk",
              )}
            </h1>
            <p>
              {t(
                "ForgetMe найдёт старые файлы и одинаковые копии. Листайте карточки и решайте, что оставить. В корзину попадёт только то, что вы подтвердите.",
                "ForgetMe знайде старі файли й однакові копії. Гортайте картки й вирішуйте, що залишити. Переміщення до кошика потребує підтвердження.",
                "Find old files and identical copies. Swipe through cards and choose what to keep. Moving files to Trash always requires confirmation.",
              )}
            </p>
            <div className="row privacy">
              <LockKeyhole />
              {t(
                "Локально · Без аккаунта · Без телеметрии",
                "Локально · Без акаунта · Без телеметрії",
                "Local only · No account · No telemetry",
              )}
            </div>
          </>
        ) : setup === 2 ? (
          <>
            <h1>
              {t(
                "Где искать файлы?",
                "Де шукати файли?",
                "Where should we look?",
              )}
            </h1>
            <p>
              {t(
                "Выберите папки. Скрытые и системные каталоги пропускаются.",
                "Виберіть теки. Приховані та системні каталоги пропускаються.",
                "Choose folders. Hidden and system folders are skipped.",
              )}
            </p>
            <Roots s={s} update={update} />
            <label>
              <input
                type="checkbox"
                checked={s.external}
                onChange={(e) => update({ ...s, external: e.target.checked })}
              />
              {t("Внешние диски", "Зовнішні диски", "External disks")}
            </label>
          </>
        ) : (
          <>
            <h1>{t("Глубина анализа", "Глибина аналізу", "Analysis depth")}</h1>
            <p>
              {t(
                "Содержимое файлов для поиска копий сравнивается локально.",
                "Вміст файлів для пошуку копій порівнюється локально.",
                "File contents are compared locally for duplicate detection.",
              )}
            </p>
            {[0, 4, 64].map((depth, i) => (
              <button
                key={depth}
                className={
                  "choice " + (s.depth === depth ? "active" : "bordered")
                }
                onClick={() => update({ ...s, depth })}
              >
                <Layers3 />
                <span className="grow text-left">
                  {
                    [
                      t(
                        "Только выбранные папки",
                        "Лише вибрані теки",
                        "Top level only",
                      ),
                      t("До 4 уровней", "До 4 рівнів", "Up to 4 levels"),
                      t(
                        "Глубокий поиск · 64 уровня",
                        "Глибокий пошук · 64 рівні",
                        "Deep scan · 64 levels",
                      ),
                    ][i]
                  }
                </span>
                {s.depth === depth && <Check />}
              </button>
            ))}
            <label>
              <input
                type="checkbox"
                checked={s.eco}
                onChange={(e) => update({ ...s, eco: e.target.checked })}
              />
              {t("Экономичный режим", "Економний режим", "Battery saver")}
            </label>
          </>
        )}
        <div className="row spread mt-6">
          <div className="dots">
            {[1, 2, 3].map((n) => (
              <i key={n} className={n === setup ? "on" : ""} />
            ))}
          </div>
          <div className="row">
            {setup > 1 && (
              <button onClick={() => set({ setup: setup - 1 })}>
                {t("Назад", "Назад", "Back")}
              </button>
            )}
            <button
              className="primary"
              disabled={setup === 2 && !s.roots.length}
              onClick={next}
            >
              {setup === 3 ? (
                <>
                  <ScanLine />
                  {t("Сканировать", "Сканувати", "Scan")}
                </>
              ) : (
                <>
                  {t("Далее", "Далі", "Next")}
                  <ArrowRight />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
export function Scan() {
  const busy = useApp((s) => !!s.boot?.progress.stage);
  const [p, put] = useState(useApp.getState().boot!.progress);
  useEffect(() => {
    if (!busy) return;
    let active = true;
    let timer: number;
    const poll = async () => {
      const v = await api<Progress>("progress");
      if (!active) return;
      put(v);
      if (!v.stage) {
        if (v.error)
          notify(
            v.error === "cancelled"
              ? t(
                  "Сканирование отменено",
                  "Сканування скасовано",
                  "Scan cancelled",
                )
              : v.error,
          );
        await refresh();
      } else timer = window.setTimeout(poll, 350);
    };
    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [busy]);
  if (!busy) return null;
  const labels: Record<string, string> = {
    walk: t("Обход папок", "Обхід тек", "Scanning folders"),
    hash: "BLAKE3",
    sample: t("Сравнение", "Порівняння", "Sampling"),
    score: "Forget Score",
    projects: t("Проекты", "Проєкти", "Projects"),
    similar: "dHash",
  };
  const control = (mode: string) => api("control", { mode });
  return (
    <div className="scan row">
      <div className="grow">
        <div className="row">
          <b>{labels[p.stage]}</b>
          {p.total > 0 && (
            <span>
              {p.done} / {p.total}
            </span>
          )}
          <small>
            {p.files} · {bytes(p.bytes)} · {time(p.elapsed)} ·{" "}
            {t("Ошибок", "Помилок", "Errors")} {p.errors}
          </small>
        </div>
        <small className="clip block" title={p.path}>
          {p.path}
        </small>
      </div>
      <button onClick={() => control(p.paused ? "resume" : "pause")}>
        {p.paused ? <Play /> : <Pause />}
      </button>
      <button onClick={() => control("cancel")}>
        <X />
      </button>
    </div>
  );
}
