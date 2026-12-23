import { useState } from "react";
import { Save, Download, Upload } from "lucide-react";
import { save, useApp, mutate, notify } from "../stores/app";
import { Roots } from "../components/Scan";
import { Modal } from "../components/Common";
import { actions, t } from "../locales";
import { bytes, factors, bindings } from "../utils";
import type { Settings as Config } from "../types";
export function Settings() {
  const boot = useApp((s) => s.boot!),
    [s, put] = useState(boot.settings),
    [tab, selectTab] = useState(0),
    [op, ask] = useState("");
  const ui = s.ui;
  const patch = (v: Partial<Config>) => put({ ...s, ...v });
  const style = (k: string, v: string | number | boolean) =>
    patch({ ui: { ...ui, [k]: v } });
  const option = (
    key: string,
    label: string,
    def: string,
    options: Record<string, string>,
  ) => (
    <label>
      {label}
      <select
        value={String(ui[key] || def)}
        onChange={(e) => style(key, e.target.value)}
      >
        {Object.entries(options).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
  );
  const check = (k: keyof Config, label: string) => (
    <label>
      <input
        checked={!!s[k]}
        type="checkbox"
        onChange={(e) => patch({ [k]: e.target.checked })}
      />
      {label}
    </label>
  );
  const number = (
    label: string,
    val: number,
    change: (v: number) => void,
    max: number,
    min = 0,
  ) => (
    <label>
      {label}
      <input
        type="number"
        value={val}
        min={min}
        max={max}
        onChange={(e) =>
          change(Math.round(Math.min(max, Math.max(min, +e.target.value))))
        }
      />
    </label>
  );
  const update = async () => {
    await save(s);
    notify(
      t(
        "Сохранено. Для обновления оценок повторите сканирование.",
        "Збережено. Для оновлення оцінок повторіть сканування.",
        "Saved. Rescan to refresh scores.",
      ),
    );
  };
  const tasks: Record<string, string> = {
    clearCache: t("Очистить кэш", "Очистити кеш", "Clear cache"),
    resetLearning: t(
      "Сбросить персонализацию",
      "Скинути персоналізацію",
      "Reset learning",
    ),
    clearHistory: t(
      "Очистить историю и сессии",
      "Очистити історію та сесії",
      "Clear history and sessions",
    ),
    resetIndex: t(
      "Сбросить индекс и решения",
      "Скинути індекс і рішення",
      "Reset index and decisions",
    ),
  };
  return (
    <div className="stack settings">
      <div className="row spread wrap">
        <div className="row compact wrap">
          {[
            t("Общие", "Загальні", "General"),
            t("Сканирование", "Сканування", "Scanning"),
            t("Карточки", "Картки", "Cards"),
            "Forget Score",
            t("Данные", "Дані", "Data"),
          ].map((v, i) => (
            <button
              className={tab === i ? "active" : ""}
              key={v}
              onClick={() => selectTab(i)}
            >
              {v}
            </button>
          ))}
        </div>
        <button
          disabled={!!boot.progress.stage}
          className="primary"
          onClick={update}
        >
          <Save />
          {t("Сохранить", "Зберегти", "Save")}
        </button>
      </div>
      <section className="panel stack">
        {tab === 0 ? (
          <>
            {option("lang", t("Язык", "Мова", "Language"), "ru", {
              ru: "Русский",
              uk: "Українська",
              en: "English",
            })}
            {option("theme", t("Тема", "Тема", "Theme"), "dark", {
              dark: t("Тёмная", "Темна", "Dark"),
              light: t("Светлая", "Світла", "Light"),
            })}
            <label>
              {t("Акцент", "Акцент", "Accent")}
              <input
                type="color"
                value={String(ui.accent || "#a78bfa")}
                onChange={(e) => style("accent", e.target.value)}
              />
            </label>
            {number(
              t("Масштаб, %", "Масштаб, %", "Scale, %"),
              Number(ui.scale || 100),
              (v) => style("scale", v),
              125,
              85,
            )}
            <label>
              <input
                type="checkbox"
                checked={ui.motion !== false}
                onChange={(e) => style("motion", e.target.checked)}
              />
              {t("Анимации", "Анімації", "Animations")}
            </label>
            <label>
              <input
                type="checkbox"
                checked={boot.autostart}
                onChange={(e) =>
                  mutate("autostart", { enabled: e.target.checked })
                }
              />
              {t("Автозапуск при входе", "Запуск при вході", "Launch at login")}
            </label>
          </>
        ) : tab === 1 ? (
          <>
            <h2>{t("Папки", "Теки", "Folders")}</h2>
            <Roots s={s} update={put} />
            <h3>{t("Исключения", "Винятки", "Exclusions")}</h3>
            <Roots s={s} update={put} exclude />
            <label>
              {t(
                "Исключить расширения",
                "Виключити розширення",
                "Skip extensions",
              )}
              <input
                placeholder="tmp, log"
                value={s.extensions}
                onChange={(e) => patch({ extensions: e.target.value })}
              />
            </label>
            {number(
              t("Глубина", "Глибина", "Depth"),
              s.depth,
              (depth) => patch({ depth }),
              512,
            )}
            {number(
              t(
                "Минимальный размер, B",
                "Мінімальний розмір, B",
                "Minimum size, B",
              ),
              s.min_size,
              (min_size) => patch({ min_size }),
              2 ** 50,
            )}
            {number(
              t(
                "Минимальный возраст, дней",
                "Мінімальний вік, днів",
                "Minimum age, days",
              ),
              s.min_age,
              (min_age) => patch({ min_age }),
              36500,
            )}
            {number(
              t("Потоки хеширования", "Потоки хешування", "Hash workers"),
              s.workers,
              (workers) => patch({ workers }),
              16,
              1,
            )}
            {number(
              t(
                "Пауза ввода-вывода, мс",
                "Пауза введення-виведення, мс",
                "I/O delay, ms",
              ),
              s.delay,
              (delay) => patch({ delay }),
              1000,
            )}
            {check(
              "eco",
              t("Экономичный режим", "Економний режим", "Battery saver"),
            )}
            {check(
              "hidden",
              t(
                "Скрытые файлы и папки",
                "Приховані файли й теки",
                "Hidden files and folders",
              ),
            )}
            {check(
              "external",
              t(
                "Внешние диски и точки монтирования",
                "Зовнішні диски та точки монтування",
                "External disks and mount points",
              ),
            )}
            {check(
              "similar",
              t(
                "Похожие изображения · требуется FFmpeg",
                "Схожі зображення · потрібен FFmpeg",
                "Similar images · requires FFmpeg",
              ),
            )}
          </>
        ) : tab === 2 ? (
          <>
            {option("order", t("Порядок", "Порядок", "Order"), "score", {
              score: "Forget Score",
              size: t("Размер", "Розмір", "Size"),
              old: t("Возраст", "Вік", "Age"),
            })}
            {number(
              t("Порог свайпа, px", "Поріг свайпу, px", "Swipe threshold, px"),
              Number(ui.swipe || 110),
              (n) => style("swipe", n),
              300,
              35,
            )}
            {number(
              t(
                "Высота предпросмотра, %",
                "Висота перегляду, %",
                "Preview height, %",
              ),
              Number(ui.media || 32),
              (n) => style("media", n),
              55,
              18,
            )}
            {number(
              t(
                "Таймер, мин · 0 без лимита",
                "Таймер, хв · 0 без ліміту",
                "Minutes · 0 unlimited",
              ),
              Number(ui.duration || 0),
              (n) => style("duration", n),
              1440,
            )}
            {Object.entries(bindings).map(([key, val], i) => (
              <div className="row spread" key={key}>
                {option(
                  key,
                  ["←", "→", "↑", "↓"][i],
                  val,
                  Object.fromEntries(Object.entries(actions()).slice(0, 4)),
                )}
                <input
                  readOnly
                  value={String(ui["key" + key] || "Arrow" + key)}
                  onKeyDown={(e) => {
                    if (
                      ![
                        "Control",
                        "Shift",
                        "Tab",
                        "Escape",
                        "Enter",
                        " ",
                      ].includes(e.key)
                    ) {
                      e.preventDefault();
                      style("key" + key, e.key);
                    }
                  }}
                />
              </div>
            ))}
            <small>
              Space · {t("Просмотр", "Перегляд", "Preview")}　Enter ·{" "}
              {t("Открыть", "Відкрити", "Open")}　Ctrl Z ·{" "}
              {t("Отмена", "Скасувати", "Undo")}　Ctrl L ·{" "}
              {t("Папка", "Тека", "Folder")}
            </small>
          </>
        ) : tab === 3 ? (
          <>
            {check(
              "adaptive",
              t(
                "Учитывать мои решения",
                "Враховувати мої рішення",
                "Learn from decisions",
              ),
            )}
            {number(
              t(
                "Снова предлагать через, дней",
                "Пропонувати знову через, днів",
                "Suggest again after days",
              ),
              s.keep_days,
              (keep_days) => patch({ keep_days }),
              36500,
              1,
            )}
            {number(
              factors()[8],
              s.access_weight,
              (access_weight) => patch({ access_weight }),
              100,
            )}
            {s.weights.map((w, i) => (
              <div key={i}>
                {number(
                  factors()[i],
                  w,
                  (v) =>
                    patch({
                      weights: s.weights.map((a, j) => (i === j ? v : a)),
                    }),
                  100,
                )}
              </div>
            ))}
            <small>
              {t(
                "Веса суммируются, итог ограничен 100. Размер в оценку не входит.",
                "Ваги додаються, максимум 100. Розмір не враховується.",
                "Weights add up to a maximum of 100. Size is excluded.",
              )}
            </small>
          </>
        ) : (
          <>
            <p className="path">
              SQLite · {bytes(boot.storage.bytes)} · {boot.storage.db}
              <br />
              {t("Кэш в памяти", "Кеш у пам’яті", "Memory cache")} ·{" "}
              {bytes(boot.storage.cache)}
              <br />
              {boot.storage.config}
            </p>
            {number(
              t("Лимит кэша, MiB", "Ліміт кешу, MiB", "Cache limit, MiB"),
              s.cache_mb,
              (cache_mb) => patch({ cache_mb }),
              512,
            )}
            {check(
              "history",
              t(
                "Хранить историю после сессии",
                "Зберігати історію після сесії",
                "Retain history after sessions",
              ),
            )}
            <div className="row wrap">
              {Object.entries(tasks).map(([k, label]) => (
                <button className="bordered" key={k} onClick={() => ask(k)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="row wrap">
              <button
                className="soft"
                onClick={async () => {
                  await mutate("export");
                  notify(boot.storage.config);
                }}
              >
                <Download />
                {t(
                  "Экспорт настроек",
                  "Експорт налаштувань",
                  "Export saved settings",
                )}
              </button>
              <label className="cursor-pointer">
                <Upload />
                {t("Импорт JSON", "Імпорт JSON", "Import JSON")}
                <input
                  hidden
                  type="file"
                  accept=".json"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file && file.size < 100000) {
                      const v = JSON.parse(await file.text());
                      if (
                        !Array.isArray(v.roots) ||
                        !v.roots.every(
                          (root: unknown) => typeof root === "string",
                        ) ||
                        !Array.isArray(v.excluded) ||
                        !v.excluded.every(
                          (path: unknown) => typeof path === "string",
                        ) ||
                        !Array.isArray(v.weights) ||
                        v.weights.length !== 7 ||
                        !v.weights.every(Number.isInteger) ||
                        !v.ui ||
                        typeof v.ui !== "object" ||
                        Array.isArray(v.ui)
                      )
                        throw Error("Invalid JSON");
                      put({ ...s, ...v });
                      selectTab(1);
                      notify(
                        t(
                          "Проверьте папки перед сохранением",
                          "Перевірте теки перед збереженням",
                          "Check folders before saving",
                        ),
                      );
                    }
                  }}
                />
              </label>
            </div>
          </>
        )}
      </section>
      {op && (
        <Modal close={() => ask("")}>
          <h2>{tasks[op]}?</h2>
          <p>
            {t(
              "Исходные файлы останутся на месте. После очистки истории восстановление через приложение станет недоступно.",
              "Файли залишаться на місці. Після очищення історії відновлення через застосунок стане недоступним.",
              "Original files remain untouched. Clearing history removes in-app restore links.",
            )}
          </p>
          <button
            className="danger"
            onClick={async () => {
              await mutate(op);
              ask("");
            }}
          >
            {tasks[op]}
          </button>
        </Modal>
      )}
    </div>
  );
}
