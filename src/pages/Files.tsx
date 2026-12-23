import { useRef, useState, useEffect } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Search,
  SlidersHorizontal,
  BookmarkPlus,
  Trash2,
  RotateCcw,
  Layers3,
  FolderOpen,
} from "lucide-react";
import { useApp, go, mutate, notify, refresh, save, set } from "../stores/app";
import { useQuery } from "../hooks/query";
import { api } from "../services/api";
import { t, kinds, actions } from "../locales";
import { bytes, date } from "../utils";
import { FileRow, Empty, Pager, Modal, open, peek } from "../components/Common";
import { start } from "./Review";
import { EventRow, type Stats, type Log } from "./Dashboard";
import type { Filters, List, Item } from "../types";
export function collections(): Record<string, string> {
  return {
    "": t("Все файлы", "Усі файли", "All files"),
    forgotten: t("Забытые", "Забуті", "Forgotten"),
    downloads: t("Загрузки", "Завантаження", "Downloads"),
    oldDownloads: t("Старые загрузки", "Старі завантаження", "Old downloads"),
    archives: t("Забытые архивы", "Забуті архіви", "Old archives"),
    installers: t("Установщики", "Інсталятори", "Installers"),
    iso: "ISO",
    screens: t("Скриншоты", "Знімки екрана", "Screenshots"),
    videos: t("Старые видео", "Старі відео", "Old videos"),
    versions: t("Версии документов", "Версії документів", "Document versions"),
    empty: t("Пустые папки", "Порожні теки", "Empty folders"),
    zero: t("Нулевой размер", "Нульовий розмір", "Zero bytes"),
    large: t("Большие · ≥100 MiB", "Великі · ≥100 MiB", "Large · ≥100 MiB"),
    backup: t("Старые резервные копии", "Старі резервні копії", "Old backups"),
    partial: t(
      "Незавершённые загрузки",
      "Незавершені завантаження",
      "Partial downloads",
    ),
    build: t(
      "Зависимости и сборки",
      "Залежності та збірки",
      "Dependencies and builds",
    ),
    temp: t("Временные", "Тимчасові", "Temporary"),
    noext: t("Без расширения", "Без розширення", "No extension"),
    capsule: t("Капсулы времени", "Капсули часу", "Time capsules"),
    favorite: t("Избранное", "Обране", "Favorites"),
    pending: t("К удалению", "До видалення", "Pending"),
  };
}
function Virtual({ items }: { items: Item[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const virtual = useVirtualizer({
    count: items.length,
    getScrollElement: () => ref.current,
    estimateSize: () => 66,
    overscan: 5,
  });
  return (
    <div className="virtual" ref={ref}>
      <div style={{ height: virtual.getTotalSize(), position: "relative" }}>
        {virtual.getVirtualItems().map((v) => (
          <div
            key={items[v.index].id}
            style={{
              position: "absolute",
              top: 0,
              width: "100%",
              height: v.size,
              transform: "translateY(" + v.start + "px)",
            }}
          >
            <FileRow item={items[v.index]} tools />
          </div>
        ))}
      </div>
    </div>
  );
}
function Extra({ q, change }: { q: Filters; change: (v: Filters) => void }) {
  const boot = useApp((s) => s.boot!),
    stats = useQuery<Stats>("stats"),
    [name, rename] = useState("");
  const select = (
    k: keyof Filters,
    label: string,
    opts: Record<string, string>,
  ) => (
    <select
      value={q[k] || ""}
      onChange={(e) => change({ [k]: e.target.value || undefined })}
    >
      <option value="">{label}</option>
      {Object.entries(opts).map(([v, n]) => (
        <option value={v} key={v}>
          {n}
        </option>
      ))}
    </select>
  );
  const saveFilter = async () => {
    const settings = boot.settings;
    await save({
      ...settings,
      ui: { ...settings.ui, ["filter:" + name]: JSON.stringify(q) },
    });
    rename("");
    notify(t("Сохранено", "Збережено", "Saved"));
  };
  return (
    <div className="panel formgrid">
      <input
        value={q.folder || ""}
        placeholder={t("Путь к папке", "Шлях до теки", "Folder path")}
        onChange={(e) => change({ folder: e.target.value })}
      />
      {select("kind", t("Категория", "Категорія", "Category"), kinds())}
      {select(
        "root",
        t("Корневая папка", "Коренева тека", "Root folder"),
        Object.fromEntries(boot.settings.roots.map((r) => [r, r])),
      )}
      {select(
        "disk",
        t("Устройство", "Пристрій", "Device"),
        Object.fromEntries((stats?.disks.devices || []).map((r) => [r, r])),
      )}
      {select(
        "action",
        t("Решение", "Рішення", "Decision"),
        Object.fromEntries(Object.entries(actions()).slice(0, 5)),
      )}
      <input
        placeholder={t("Расширение", "Розширення", "Extension")}
        value={q.ext || ""}
        onChange={(e) =>
          change({ ext: e.target.value.toLowerCase().replace(/^\./, "") })
        }
      />
      {(["min", "max", "age", "score"] as const).map((k, i) => (
        <input
          type="number"
          min="0"
          key={k}
          placeholder={
            [
              "Min · MiB",
              "Max · MiB",
              t("Возраст, дней ≥", "Вік, днів ≥", "Age, days ≥"),
              "Score ≥",
            ][i]
          }
          value={q[k] === undefined ? "" : q[k]! / (i < 2 ? 2 ** 20 : 1)}
          onChange={(e) =>
            change({
              [k]: e.target.value
                ? Math.round(+e.target.value * (i < 2 ? 2 ** 20 : 1))
                : undefined,
            })
          }
        />
      ))}
      {(["after", "before"] as const).map((k, i) => (
        <label key={k}>
          {i ? t("До", "До", "Before") : t("От", "Від", "From")}
          <input
            type="date"
            value={
              q[k] ? new Date(q[k]! * 1000).toISOString().slice(0, 10) : ""
            }
            onChange={(e) =>
              change({
                [k]: e.target.value
                  ? Date.parse(e.target.value) / 1000
                  : undefined,
              })
            }
          />
        </label>
      ))}
      <div className="row">
        <input
          className="grow"
          placeholder={t("Имя фильтра", "Назва фільтра", "Filter name")}
          value={name}
          onChange={(e) => rename(e.target.value)}
        />
        <button disabled={!name.trim()} onClick={saveFilter}>
          <BookmarkPlus />
        </button>
      </div>
    </div>
  );
}
function EmptyDirs() {
  const [offset, move] = useState(0),
    dirs = useQuery<{ id: number; display: string }[]>("empty", { offset });
  return (
    <div className="panel stack">
      {!dirs?.length && <Empty />}
      {dirs?.slice(0, 80).map((d) => (
        <button key={d.id} onClick={() => open(d.id, "folder")}>
          <FolderOpen />
          <span className="clip">{d.display}</span>
        </button>
      ))}
      <Pager offset={offset} onChange={move} more={(dirs?.length || 0) > 80} />
    </div>
  );
}
export function Files() {
  const { boot, page, filters } = useApp();
  const [q, put] = useState<Filters>({
    collection: page === "files" ? "" : page,
    sort: page === "large" ? "size" : "score",
    ...filters,
  });
  const [offset, move] = useState(0),
    [extra, toggle] = useState(false),
    [confirm, ask] = useState(false),
    [working, work] = useState(false);
  const trash = page === "pending";
  const result = useQuery<List>(
    "list",
    { filters: q, offset, limit: 100 },
    q.q ? 200 : 0,
  );
  useEffect(() => {
    if (result && offset >= result.count && offset > 0)
      move(Math.max(0, offset - 100));
  }, [offset, result]);
  const change = (patch: Filters) => {
    move(0);
    put({ ...q, ...patch });
  };
  const send = async () => {
    if (!result || working) return;
    work(true);
    let n = 0;
    try {
      for (const f of result.items) {
        await api("trash", { id: f.id, confirmed: true });
        n++;
      }
    } finally {
      work(false);
      ask(false);
      move(0);
      await refresh();
      notify(
        t("В корзину перемещено", "До кошика переміщено", "Moved to trash") +
          " · " +
          n,
      );
    }
  };
  return (
    <div className="stack files">
      {trash ? (
        <div className="panel stack">
          <div className="row spread">
            <h2>
              {t(
                "Ожидают подтверждения",
                "Очікують підтвердження",
                "Awaiting confirmation",
              )}
            </h2>
            <button
              className="danger"
              disabled={!result?.items.length || !!boot!.progress.stage}
              onClick={() => ask(true)}
            >
              <Trash2 />
              {t(
                "Проверить и переместить",
                "Перевірити та перемістити",
                "Review and move",
              )}
            </button>
          </div>
          <p>
            {t(
              "Файлы пока на месте. Восстановление доступно в истории. Корзина занимает место на диске.",
              "Файли поки на місці. Відновлення доступне в історії. Кошик займає місце на диску.",
              "Files remain in place. Restore via History. Trash still occupies disk space.",
            )}
          </p>
        </div>
      ) : (
        <>
          <div className="row wrap">
            <label className="field grow">
              <Search />
              <input
                placeholder={t(
                  "Имя или путь",
                  "Назва або шлях",
                  "Name or path",
                )}
                value={q.q || ""}
                onChange={(e) => change({ q: e.target.value })}
              />
            </label>
            <select
              value={q.collection}
              onChange={(e) => {
                const key = e.target.value;
                if (key.startsWith("filter:")) {
                  move(0);
                  put(JSON.parse(String(boot!.settings.ui[key])));
                } else if (key === "pending") go("pending");
                else change({ collection: key });
              }}
            >
              {Object.entries(collections()).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
              {Object.keys(boot!.settings.ui)
                .filter((k) => k.startsWith("filter:"))
                .map((k) => (
                  <option key={k} value={k}>
                    ★ {k.slice(7)}
                  </option>
                ))}
            </select>
            <select
              value={q.sort}
              onChange={(e) => change({ sort: e.target.value })}
            >
              <option value="score">Forget Score</option>
              <option value="size">
                {t("По размеру", "За розміром", "Size")}
              </option>
              <option value="name">{t("По имени", "За назвою", "Name")}</option>
              <option value="old">
                {t("Сначала старые", "Спочатку старі", "Oldest")}
              </option>
              <option value="new">
                {t("Сначала новые", "Спочатку нові", "Newest")}
              </option>
            </select>
            <button
              className={extra ? "active" : "bordered"}
              onClick={() => toggle(!extra)}
            >
              <SlidersHorizontal />
            </button>
            <button
              onClick={() => {
                move(0);
                put({ collection: "", sort: "score" });
              }}
            >
              <RotateCcw />
            </button>
          </div>
          {extra && <Extra q={q} change={change} />}
        </>
      )}
      {!trash &&
        Object.keys(boot!.settings.ui).some((k) => k.startsWith("filter:")) && (
          <div className="row wrap">
            {Object.keys(boot!.settings.ui)
              .filter((k) => k.startsWith("filter:"))
              .map((k) => (
                <div className="row compact" key={k}>
                  <button
                    className="soft"
                    onClick={() => {
                      move(0);
                      put(JSON.parse(String(boot!.settings.ui[k])));
                    }}
                  >
                    {k.slice(7)}
                  </button>
                  <button
                    title={t(
                      "Удалить фильтр",
                      "Видалити фільтр",
                      "Remove filter",
                    )}
                    onClick={() => {
                      const ui = { ...boot!.settings.ui };
                      delete ui[k];
                      save({ ...boot!.settings, ui });
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
          </div>
        )}
      {q.collection === "empty" ? (
        <EmptyDirs />
      ) : (
        <>
          <div className="row spread">
            <small>
              {result ? result.count + " · " + bytes(result.bytes) : "…"}
            </small>
            <div className="row">
              {!trash && (
                <button
                  className="soft"
                  disabled={!result?.count || !!boot!.progress.stage}
                  onClick={() => start("add", q)}
                >
                  <Layers3 />
                  {t("В очередь разбора", "До черги розбору", "Add to review")}
                </button>
              )}
              <button title="Ctrl Z" onClick={() => mutate("undo")}>
                <RotateCcw />
                {t("Отменить", "Скасувати", "Undo")}
              </button>
            </div>
          </div>
          {result &&
            (result.items.length ? (
              <Virtual items={result.items} key={offset} />
            ) : (
              <Empty />
            ))}
          <Pager
            offset={offset}
            step={100}
            more={(result?.count || 0) > offset + 100}
            onChange={move}
          />
        </>
      )}
      {confirm && result && (
        <Modal
          close={() => {
            if (!working) ask(false);
          }}
        >
          <h2>
            {t(
              "Переместить эту страницу в корзину?",
              "Перемістити цю сторінку до кошика?",
              "Move this page to Trash?",
            )}
          </h2>
          <p>
            {result.items.length} ·{" "}
            {bytes(result.items.reduce((s, f) => s + f.size, 0))}
          </p>
          <div className="confirmList">
            {result.items.map((f) => (
              <div className="path" key={f.id}>
                {f.display} · {bytes(f.size)}
              </div>
            ))}
          </div>
          <button disabled={working} className="danger" onClick={send}>
            {working
              ? "…"
              : t(
                  "Подтверждаю перемещение",
                  "Підтверджую переміщення",
                  "Confirm move",
                )}
          </button>
        </Modal>
      )}
    </div>
  );
}
export function History() {
  const [offset, move] = useState(0),
    logs = useQuery<Log[]>("history", { offset });
  return (
    <div className="panel stack">
      {!logs?.length && <Empty />}
      {logs?.slice(0, 80).map((h) => (
        <div key={h.id} className="row">
          <div className="grow">
            <EventRow log={h} />
          </div>
          {!!h.restorable && (
            <button
              className="soft"
              onClick={async () => {
                await mutate("restore", { id: h.id });
                notify(
                  t(
                    "Восстановлено. Обновите индекс.",
                    "Відновлено. Оновіть індекс.",
                    "Restored. Rescan to update.",
                  ),
                );
              }}
            >
              <RotateCcw />
              {t("Восстановить", "Відновити", "Restore")}
            </button>
          )}
        </div>
      ))}
      <Pager offset={offset} more={(logs?.length || 0) > 80} onChange={move} />
    </div>
  );
}
export function Palette() {
  const [q, put] = useState(""),
    result = useQuery<List>("list", { filters: { q }, limit: 8 }, 150);
  const close = () => set({ palette: false });
  const saved = useApp((s) => s.boot!.settings.ui);
  const matches = (name: string) =>
    name.toLowerCase().includes(q.toLowerCase());
  const nav = navigation().filter((n) => matches(n[2]));
  return (
    <Modal close={close}>
      <label className="field mr-9">
        <Search />
        <input
          autoFocus
          value={q}
          onChange={(e) => put(e.target.value)}
          placeholder={t(
            "Команда, файл или коллекция",
            "Команда, файл або колекція",
            "Command, file or collection",
          )}
          onKeyDown={(e) => {
            if (e.key === "Enter") go("files", { q });
          }}
        />
      </label>
      <div className="palette">
        {q &&
          result?.items.map((item) => (
            <button
              key={item.id}
              onClick={() => {
                close();
                peek(item);
              }}
            >
              <span className="clip">{item.display}</span>
            </button>
          ))}
        {matches(t("Сканировать", "Сканувати", "Scan")) && (
          <button
            onClick={() => {
              close();
              mutate("scan");
            }}
          >
            {t("Сканировать", "Сканувати", "Scan")}
          </button>
        )}
        {Object.entries(saved)
          .filter(([key]) => key.startsWith("filter:") && matches(key.slice(7)))
          .map(([key, value]) => (
            <button
              key={key}
              onClick={() => go("files", JSON.parse(String(value)))}
            >
              <BookmarkPlus />
              {key.slice(7)}
            </button>
          ))}
        {nav.map(([key, I, name]) => (
          <button key={key} onClick={() => go(key)}>
            <I />
            {name}
          </button>
        ))}
        {Object.entries(collections())
          .filter(([, name]) => matches(name))
          .map(([key, name]) => (
            <button key={key} onClick={() => go("files", { collection: key })}>
              <SlidersHorizontal />
              {name}
            </button>
          ))}
      </div>
    </Modal>
  );
}
import { navigation } from "../layouts/Nav";
export function Timeline() {
  const data = useQuery<Stats>("stats");
  return (
    <div className="stack">
      <p>
        {t(
          "По дате последнего изменения",
          "За датою останньої зміни",
          "By last modification date",
        )}
      </p>
      {data?.months.map((m, i) => {
        const [year, month] = m.month.split("-").map(Number);
        return (
          <div key={m.month}>
            {(i === 0 ||
              !data.months[i - 1].month.startsWith(String(year))) && (
              <h2 className="accent mb-3">{year}</h2>
            )}
            <button
              className="panel row spread w-full"
              onClick={() =>
                go("files", {
                  after: new Date(year, month - 1, 1).getTime() / 1000,
                  before: new Date(year, month, 1).getTime() / 1000,
                  sort: "old",
                })
              }
            >
              <span>
                {date(new Date(year, month - 1, 1).getTime() / 1000).replace(
                  /^1 /,
                  "",
                )}
              </span>
              <small>
                {m.n} · {bytes(m.bytes)}
              </small>
            </button>
          </div>
        );
      })}
      {!data?.months.length && <Empty />}
    </div>
  );
}
