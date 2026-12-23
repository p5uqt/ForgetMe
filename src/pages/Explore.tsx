import { lazy, Suspense, useState } from "react";
import {
  ChevronRight,
  FolderOpen,
  ShieldCheck,
  TriangleAlert,
  Plus,
  MoreHorizontal,
} from "lucide-react";
import { useQuery } from "../hooks/query";
import { go, mutate, notify, useApp } from "../stores/app";
import { api } from "../services/api";
import { t } from "../locales";
import { bytes, date, base, colors, days } from "../utils";
import {
  Empty,
  FileRow,
  Glyph,
  Pager,
  Modal,
  open,
  peek,
} from "../components/Common";
import { Media } from "../components/Preview";
import { start } from "./Review";
import type { Item } from "../types";
const Chart = lazy(() => import("../components/Chart"));
type Group = {
  key: string;
  n: number;
  bytes: number;
  possible: number;
  items: Item[];
};
function Copies({ g, mode }: { g: Group; mode: string }) {
  const [keep, choose] = useState(g.items[0].id);
  const exact = mode === "duplicates";
  const list = [...g.items];
  return (
    <section className="panel stack">
      <div className="row">
        <div className="thumb">
          <Media item={g.items[0]} />
        </div>
        <div className="grow">
          <h2 className="clip">
            {mode === "versions" ? g.key : g.items[0].name}
          </h2>
          <small>
            {g.n} · {bytes(g.bytes)}{" "}
            {exact &&
              " · ≈ " +
                bytes(g.possible) +
                " " +
                t("экономии", "економії", "savings")}
          </small>
        </div>
        {exact && g.n === list.length && (
          <button
            className="soft"
            onClick={async () => {
              await mutate("choose", { id: keep });
              notify(
                t(
                  "Проверьте очередь в корзине",
                  "Перевірте чергу в кошику",
                  "Review queue in Trash",
                ),
              );
            }}
          >
            <ShieldCheck />
            {t("Отметить остальные", "Позначити решту", "Queue others")}
          </button>
        )}
      </div>
      {exact && (
        <>
          <small>
            {t(
              "Рекомендуем сохранить самую раннюю копию по дате изменения. Можно выбрать другую папку или файл.",
              "Радимо зберегти найранішу копію за датою зміни. Можна вибрати іншу теку або файл.",
              "Keep the earliest modified copy for its history, or choose another file or folder.",
            )}
          </small>
          <div className="row wrap">
            <button className="bordered" onClick={() => choose(list[0].id)}>
              {t("Старейшая", "Найстаріша", "Oldest")}
            </button>
            {g.n === list.length && (
              <button
                className="bordered"
                onClick={() => choose(list.at(-1)!.id)}
              >
                {t("Новейшая", "Найновіша", "Newest")}
              </button>
            )}
            <select
              className="grow"
              value={keep}
              onChange={(e) => choose(+e.target.value)}
            >
              {list.map((f) => (
                <option value={f.id} key={f.id}>
                  {f.display}
                </option>
              ))}
            </select>
          </div>
        </>
      )}
      <div>
        {list.map((f) => (
          <div className="row" key={f.id}>
            {exact && (
              <input
                type="radio"
                checked={keep === f.id}
                onChange={() => choose(f.id)}
              />
            )}
            <div className="grow">
              <FileRow item={f} tools />
            </div>
          </div>
        ))}
      </div>
      {g.n > list.length && (
        <button
          className="soft"
          onClick={() =>
            go("files", {
              [exact ? "hash" : mode === "similar" ? "cluster" : "version"]:
                g.key,
              sort: "old",
            })
          }
        >
          {t("Все файлы", "Усі файли", "All files")} · {g.n}
        </button>
      )}
    </section>
  );
}
export function Duplicates() {
  const [mode, change] = useState("duplicates"),
    [offset, move] = useState(0);
  const groups = useQuery<Group[]>("groups", { mode, offset });
  return (
    <div className="stack">
      <div className="row">
        {["duplicates", "similar", "versions"].map((key, i) => (
          <button
            className={key === mode ? "active" : ""}
            key={key}
            onClick={() => {
              change(key);
              move(0);
            }}
          >
            {
              [
                t("Идентичные", "Ідентичні", "Identical"),
                t("Похожие фото", "Схожі фото", "Similar photos"),
                t(
                  "Версии документов",
                  "Версії документів",
                  "Document versions",
                ),
              ][i]
            }
          </button>
        ))}
      </div>
      <p>
        {mode === "duplicates"
          ? t(
              "BLAKE3 · Перед перемещением файлы сравниваются побайтово. Экономия приблизительная.",
              "BLAKE3 · Перед переміщенням файли порівнюються побайтово. Економія приблизна.",
              "BLAKE3 · Byte comparison before trash. Savings are approximate.",
            )
          : mode === "similar"
            ? t(
                "dHash · Включите поиск похожих фото в настройках и пересканируйте. Совпадение не означает идентичность.",
                "dHash · Увімкніть у налаштуваннях і повторіть сканування. Збіг не означає тотожність.",
                "Enable dHash in settings and rescan. Similarity does not imply equality.",
              )
            : t(
                "По сходству имён, от старых к новым. Содержимое может различаться.",
                "За схожістю назв, від старих до нових. Вміст може відрізнятися.",
                "Similar names, oldest first. Content may differ.",
              )}
      </p>
      {groups?.slice(0, 20).map((g) => (
        <Copies key={g.key} g={g} mode={mode} />
      ))}
      {groups && !groups.length && <Empty />}
      <Pager
        offset={offset}
        more={(groups?.length || 0) > 20}
        step={20}
        onChange={move}
      />
    </div>
  );
}
type Project = {
  name: string;
  path: string;
  kind: string;
  modified: number;
  git: number;
  size: number;
  build: number;
  deps: number;
  dirty: string;
};
export function Projects() {
  const [offset, move] = useState(0),
    data = useQuery<Project[]>("projects", { offset });
  return (
    <div className="stack">
      <p>
        {t(
          "Сначала проекты с самой давней активностью. Проверяйте содержимое каждой папки.",
          "Спочатку проєкти з найдавнішою активністю. Перевіряйте вміст кожної теки.",
          "Least recently active first. Inspect the contents of each folder.",
        )}
      </p>
      {data?.slice(0, 80).map((p) => (
        <div className="panel stack" key={p.path}>
          <div className="row spread">
            <h2 className="clip">
              {p.name} · {p.kind}
            </h2>
            <b>{bytes(p.size)}</b>
          </div>
          <small className="path">{p.path}</small>
          <div className="row wrap">
            <span>
              {t("Исходники", "Джерела", "Sources")} · {date(p.modified)}
            </span>
            <span>Git · {date(p.git)}</span>
            {(p.modified || p.git) &&
            days(Math.max(p.modified, p.git)) >= 180 ? (
              <span className="tag">≥ 180 d</span>
            ) : null}
          </div>
          <p className="warning">
            <TriangleAlert className="inline" />{" "}
            {p.dirty === "changed" && (
              <b>
                {t(
                  "Файлы отличаются от индекса Git.",
                  "Файли відрізняються від індексу Git.",
                  "Files differ from the Git index.",
                )}
              </b>
            )}{" "}
            {t(
              "Возможны пользовательские файлы и несохранённые в Git изменения. Папки автоматически не удаляются.",
              "Можливі власні файли й незбережені у Git зміни. Теки автоматично не видаляються.",
              "May contain user files and uncommitted work. Check Git before cleanup.",
            )}
          </p>
          <button
            className="soft"
            disabled={!p.build && !p.deps}
            onClick={() =>
              go("files", {
                folder: p.path,
                collection: "build",
                sort: "size",
              })
            }
          >
            {t(
              "Проверить зависимости",
              "Перевірити залежності",
              "Inspect dependencies",
            )}{" "}
            · {bytes(p.deps)} + {t("сборки", "збірки", "builds")} ·{" "}
            {bytes(p.build)}
            <ChevronRight />
          </button>
        </div>
      ))}
      {data && !data.length && <Empty />}
      <Pager offset={offset} more={(data?.length || 0) > 80} onChange={move} />
    </div>
  );
}
type Entry = {
  id: number;
  display: string;
  size: number;
  kind: string;
  children?: Entry[];
};
export function DiskMap() {
  const [id, enter] = useState(useApp.getState().filters.dir),
    [roots, showRoots] = useState(false),
    [offset, move] = useState(0),
    [mode, change] = useState("treemap"),
    [context, menu] = useState<Entry>();
  const data = useQuery<{ entries: Entry[]; crumbs: Entry[]; total: number }>(
    "map",
    {
      id,
      offset,
      roots,
    },
  );
  const entries = data?.entries.slice(0, 300) || [],
    total = data?.crumbs.at(-1)?.size ?? data?.total ?? 0;
  const nodes = [...entries];
  const seriesData = entries.map((e, i) => {
    const color =
      e.kind === "folder"
        ? ["#9e86ee", "#7d9ee9", "#6ac2bd", "#e2ae79", "#ac9fd4"][i % 5]
        : colors[e.kind];
    const children = e.children
      ?.filter((v) => v.size > 0)
      .map((child) => ({
        name: base(child.display),
        value: child.size,
        entryIndex: nodes.push(child) - 1,
        itemStyle: {
          color: child.kind === "folder" ? color : colors[child.kind],
        },
        label: { show: total > 0 && child.size / total > 0.025 },
      }));
    return {
      name: base(e.display),
      value: e.size,
      entryIndex: i,
      children: children?.length ? children : undefined,
      itemStyle: { color },
      label: { show: total > 0 && e.size / total > 0.02 },
    };
  });
  const visit = (id?: number) => {
    move(0);
    showRoots(id === undefined);
    enter(id);
    menu(undefined);
  };
  const select = async (e: Entry) => {
    if (!e) return;
    if (e.kind === "folder") visit(e.id);
    else peek(await api<Item>("item", { id: e.id }));
  };
  const folder = context?.kind === "folder";
  const percent = (n: number) =>
    total ? ((100 * n) / total).toFixed(2) + "%" : "—";
  return (
    <div className="stack">
      <div className="row spread wrap">
        <div className="row wrap compact">
          <button className="soft" onClick={() => visit()}>
            <FolderOpen />
          </button>
          {data?.crumbs.map((e) => (
            <button
              className="clip"
              key={e.id}
              title={e.display}
              onClick={() => visit(e.id)}
            >
              {base(e.display)}
              <ChevronRight />
            </button>
          ))}
        </div>
        <div className="row compact">
          {["treemap", "sunburst", "table"].map((m, i) => (
            <button
              key={m}
              className={mode === m ? "active" : ""}
              onClick={() => change(m)}
            >
              {["Treemap", "Sunburst", t("Таблица", "Таблиця", "Table")][i]}
            </button>
          ))}
        </div>
      </div>
      {entries.length ? (
        mode === "table" ? (
          <div className="panel">
            {entries.map((e) => (
              <div
                className="row"
                key={e.display}
                onContextMenu={(ev) => {
                  ev.preventDefault();
                  menu(e);
                }}
              >
                <button className="grow" onClick={() => select(e)}>
                  <Glyph kind={e.kind} />
                  <span className="clip grow text-left">{base(e.display)}</span>
                  {bytes(e.size)} <small>{percent(e.size)}</small>
                </button>
                <button onClick={() => menu(e)}>
                  <MoreHorizontal />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <Suspense>
            <Chart
              height="62vh"
              select={(i, ctx) => (ctx ? menu(nodes[i]) : select(nodes[i]))}
              option={{
                tooltip: {
                  renderMode: "richText",
                  formatter: (p: { value: number; name: string }) =>
                    p.name + "\n" + bytes(p.value) + " · " + percent(p.value),
                },
                series: [
                  {
                    type: mode,
                    sort: false,
                    nodeClick: false,
                    roam: mode === "treemap",
                    breadcrumb: { show: false },
                    left: 0,
                    top: 0,
                    width: "100%",
                    height: "100%",
                    radius: ["15%", "94%"],
                    upperLabel: {
                      show: true,
                      height: 32,
                      color: "#f3f4f6",
                      fontWeight: 600,
                    },
                    labelLayout: { hideOverlap: true },
                    label: {
                      color: "#131321",
                      overflow: "truncate",
                      fontWeight: 600,
                      formatter: "{b}",
                    },
                    itemStyle: {
                      borderWidth: 2,
                      borderColor: "#101116",
                      gapWidth: 3,
                      borderRadius: 9,
                    },
                    data: seriesData,
                  },
                ],
              }}
            />
          </Suspense>
        )
      ) : (
        <Empty />
      )}
      <small>
        {bytes(total)} ·{" "}
        {t(
          "До 300 объектов на странице. Правый клик открывает меню.",
          "До 300 об’єктів на сторінці. Правий клік відкриває меню.",
          "Up to 300 entries per page. Right-click for actions.",
        )}
      </small>
      <Pager
        offset={offset}
        more={(data?.entries.length || 0) > 300}
        onChange={move}
        step={300}
      />
      {context && (
        <Modal close={() => menu(undefined)}>
          <h2 className="path mr-10">{context.display}</h2>
          <button
            onClick={() => open(context.id, folder ? "folder" : "location")}
          >
            <FolderOpen />
            {t("Открыть папку", "Відкрити теку", "Open folder")}
          </button>
          <button
            className="soft"
            onClick={() =>
              start(
                "add",
                folder ? { folder: context.display } : {},
                0,
                folder ? undefined : context.id,
              )
            }
          >
            <Plus />
            {t("Добавить в разбор", "Додати до розбору", "Add to review")}
          </button>
        </Modal>
      )}
    </div>
  );
}
