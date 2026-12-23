import {
  Image,
  FileCode2,
  FileText,
  File,
  Film,
  FileArchive,
  Music2,
  Folder,
  ChevronLeft,
  ChevronRight,
  Copy,
  X,
  FolderOpen,
  FileSearch,
  Check,
  Star,
  Trash2,
  Clock3,
  Undo2,
} from "lucide-react";
import type { Item } from "../types";
import { bytes, colors, date } from "../utils";
import { actions, t } from "../locales";
import { api } from "../services/api";
import { mutate, set, notify, useApp } from "../stores/app";
import type { ReactNode } from "react";
export const icons: Record<string, typeof File> = {
  image: Image,
  code: FileCode2,
  document: FileText,
  archive: FileArchive,
  audio: Music2,
  video: Film,
  other: File,
  folder: Folder,
};
export function Glyph({
  kind,
  large = false,
}: {
  kind: string;
  large?: boolean;
}) {
  const Icon = icons[kind] || File;
  return (
    <div
      className={"glyph " + (large ? "large" : "")}
      style={{ color: colors[kind] }}
    >
      <Icon />
    </div>
  );
}
export const peek = (preview: Item) => set({ preview });
export const open = (id: number, mode = "location") =>
  api("open", { id, mode });
export function Path({ item }: { item: Item }) {
  return (
    <div className="row pathline">
      <span className="clip" title={item.display}>
        {item.display}
      </span>
      <button
        title={t("Копировать", "Копіювати", "Copy")}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(item.display);
          } catch {
            const area = document.createElement("textarea");
            area.value = item.display;
            document.body.append(area);
            area.select();
            document.execCommand("copy");
            area.remove();
          }
          notify(t("Путь скопирован", "Шлях скопійовано", "Path copied"));
        }}
      >
        <Copy />
      </button>
      <button
        title={t("Показать в папке", "Показати в теці", "Open location")}
        onClick={() => open(item.id)}
      >
        <FolderOpen />
      </button>
    </div>
  );
}
export function Empty({ children }: { children?: ReactNode }) {
  return (
    <div className="empty">
      <FileSearch />
      {children || t("Файлов пока нет", "Файлів поки немає", "No files yet")}
    </div>
  );
}
export function Modal({
  children,
  close,
  wide = false,
}: {
  children: ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className={"dialog panel stack " + (wide ? "wide" : "")}
        role="dialog"
        aria-modal="true"
      >
        <button className="close" onClick={close} aria-label="Close">
          <X />
        </button>
        {children}
      </div>
    </div>
  );
}
export function Pager({
  offset,
  onChange,
  more,
  step = 80,
}: {
  offset: number;
  onChange: (n: number) => void;
  more: boolean;
  step?: number;
}) {
  return offset || more ? (
    <div className="row justify-center">
      <button disabled={!offset} onClick={() => onChange(offset - step)}>
        <ChevronLeft />
      </button>
      {1 + offset / step}
      <button disabled={!more} onClick={() => onChange(offset + step)}>
        <ChevronRight />
      </button>
    </div>
  ) : null;
}
export async function decide(item: Item, action: string, until?: number) {
  await mutate("decide", { id: item.id, action, until });
  set({ preview: undefined });
}
export function Actions({
  item,
  full = false,
}: {
  item: Item;
  full?: boolean;
}) {
  const busy = useApp((s) => !!s.boot?.progress.stage);
  const options =
    item.action && (!item.until || item.until > Date.now() / 1000)
      ? ["clear"]
      : ["pending", "later", "favorite", "keep"];
  return (
    <div className="row compact">
      {options.map((a) => {
        const I = {
          clear: Undo2,
          pending: Trash2,
          keep: Check,
          later: Clock3,
          favorite: Star,
        }[a]!;
        return (
          <button
            key={a}
            className={a === "pending" ? "red" : a === "keep" ? "green" : ""}
            disabled={busy || (a === "pending" && item.links > 1)}
            title={actions()[a]}
            onClick={() => decide(item, a)}
          >
            <I />
            {full && actions()[a]}
          </button>
        );
      })}
    </div>
  );
}
export function FileRow({
  item,
  tools = false,
}: {
  item: Item;
  tools?: boolean;
}) {
  return (
    <div className="file row">
      <button className="grow" onClick={() => peek(item)}>
        <Glyph kind={item.kind} />
        <span className="grow text-left">
          <b className="clip block">{item.name}</b>
          <small className="clip block" title={item.display}>
            {item.display}
          </small>
        </span>
      </button>
      {tools && (
        <small>
          {item.action ? actions()[item.action] : date(item.modified)}
        </small>
      )}
      <span>{bytes(item.size)}</span>
      <span className={"score " + (item.score >= 70 ? "hot" : "")}>
        {item.score}
      </span>
      {tools && <Actions item={item} />}
    </div>
  );
}
