import {
  motion,
  useMotionValue,
  useTransform,
  animate,
  AnimatePresence,
} from "motion/react";
import { useEffect, useRef, useState } from "react";
import {
  Clock3,
  Check,
  Trash2,
  Star,
  Undo2,
  Timer,
  Layers3,
  Flag,
} from "lucide-react";
import { useApp, mutate, go, set } from "../stores/app";
import { api } from "../services/api";
import { useQuery } from "../hooks/query";
import { Media, Info } from "../components/Preview";
import { open, decide, Empty } from "../components/Common";
import { actions, t } from "../locales";
import { bytes, direction, bindings, time } from "../utils";
import type { Item, List, Filters } from "../types";
export async function start(
  mode = "normal",
  filters: Filters = {},
  target = 0,
  id?: number,
) {
  const ui = useApp.getState().boot!.settings.ui;
  await mutate("start", {
    mode,
    filters,
    target,
    id,
    sort: ui.order,
    seconds: mode === "five" ? 300 : Number(ui.duration || 0) * 60,
  });
  go("review");
}
export function Modes() {
  const [goal, change] = useState(5);
  const busy = useApp((s) => !!s.boot?.progress.stage);
  return (
    <div className="panel stack">
      <h2>{t("Выберите режим", "Виберіть режим", "Choose a session")}</h2>
      <div className="row wrap">
        <button disabled={busy} className="primary" onClick={() => start()}>
          <Layers3 />
          {t("Начать разбор", "Почати розбір", "Start review")}
        </button>
        <button
          disabled={busy}
          className="bordered"
          onClick={() => start("five")}
        >
          <Timer />
          {t("5 минут", "5 хвилин", "5 minutes")}
        </button>
        <input
          type="number"
          min=".1"
          step=".5"
          className="w-20"
          value={goal}
          onChange={(e) => change(+e.target.value)}
        />
        <button
          className="soft"
          disabled={busy || goal <= 0}
          onClick={() => start("goal", {}, Math.round(goal * 2 ** 30))}
        >
          <Flag />
          {t("Освободить", "Звільнити", "Free")} {goal} GiB
        </button>
      </div>
      <small>
        {t(
          "Цель рассчитана по логическому размеру. Каждый файл вы проверяете сами.",
          "Ціль за логічним розміром. Кожен файл ви перевіряєте самі.",
          "Target uses logical size. Review every file individually.",
        )}
      </small>
    </div>
  );
}
const icon = { pending: Trash2, keep: Check, favorite: Star, later: Clock3 };
const tones: Record<string, string> = {
  pending: "var(--red)",
  keep: "var(--green)",
  favorite: "var(--yellow)",
  later: "var(--accent)",
};
function Card({ item }: { item: Item }) {
  const { boot, palette, preview } = useApp(),
    ui = boot!.settings.ui;
  const x = useMotionValue(0),
    y = useMotionValue(0),
    rotate = useTransform(x, [-320, 320], [-9, 9]);
  const [hint, change] = useState(""),
    lock = useRef(false);
  const action = (dir: string) => String(ui[dir] || bindings[dir]);
  const take = async (dir: string) => {
    if (lock.current || boot!.progress.stage) return;
    lock.current = true;
    try {
      await decide(item, action(dir));
    } finally {
      lock.current = false;
      change("");
      animate(x, 0);
      animate(y, 0);
    }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        palette ||
        preview ||
        e.target instanceof HTMLInputElement ||
        e.repeat
      )
        return;
      const arrow = Object.keys(bindings).find(
        (d) =>
          e.key.toLowerCase() ===
          String(ui["key" + d] || "Arrow" + d).toLowerCase(),
      );
      if (e.ctrlKey && e.key.toLowerCase() === "l") open(item.id);
      else if (arrow) take(arrow);
      else if (e.code === "Space") set({ preview: item });
      else if (e.key === "Enter") open(item.id, "file");
      else if (e.key === "Escape") go("home");
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <>
      <motion.div
        className="reviewCard panel"
        style={{ x, y, rotate, borderColor: tones[hint], touchAction: "none" }}
        drag
        dragMomentum={false}
        onDrag={(_, v) => {
          const dir = direction(v.offset.x, v.offset.y, 40);
          change(dir ? action(dir) : "");
        }}
        onDragEnd={(_, v) => {
          const dir = direction(
            v.offset.x,
            v.offset.y,
            Number(ui.swipe || 110),
          );
          if (dir) take(dir);
          else {
            change("");
            for (const val of [x, y])
              animate(val, 0, { type: "spring", stiffness: 390, damping: 25 });
          }
        }}
      >
        <Media item={item} />
        <Info item={item} />
        {hint && (
          <div className="swipeHint" style={{ color: tones[hint] }}>
            {actions()[hint]}
          </div>
        )}
      </motion.div>
      <div className="row decisions">
        {["left", "down", "up", "right"].map((d, i) => {
          const a = action(d),
            Icon = icon[a as keyof typeof icon] || Check;
          return (
            <button
              key={d}
              disabled={
                !!boot!.progress.stage || (a === "pending" && item.links > 1)
              }
              title={actions()[a]}
              onClick={() => take(d)}
              style={{ color: tones[a] }}
            >
              <Icon />
              <span>{actions()[a]}</span>
              <kbd>{String(ui["key" + d] || ["←", "↓", "↑", "→"][i])}</kbd>
            </button>
          );
        })}
      </div>
    </>
  );
}
export function Review() {
  const { boot } = useApp(),
    session = boot!.session;
  const data = useQuery<List>("list", {
    filters: { collection: "queue", sort: "position" },
    limit: 3,
  });
  const [seconds, put] = useState(session.seconds);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const a = useApp.getState();
      if (
        !a.preview &&
        !a.palette &&
        session.seen &&
        e.ctrlKey &&
        e.key.toLowerCase() === "z"
      ) {
        e.preventDefault();
        mutate("undo");
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [session.seen]);
  const stopped = !!session.limit_s && seconds >= session.limit_s;
  useEffect(() => {
    if (!session.id || stopped || !session.left || boot!.progress.stage) return;
    let pending = 0;
    const send = () => {
      if (pending) api("tick", { seconds: pending, id: session.id });
      pending = 0;
    };
    const timer = setInterval(() => {
      if (!document.hidden) {
        put((s) => s + 1);
        pending++;
        if (pending >= 10) send();
      }
    }, 1000);
    return () => {
      clearInterval(timer);
      send();
    };
  }, [session.id, stopped, session.left > 0, boot!.progress.stage]);
  const end = async () => {
    await mutate("finish");
    go("pending");
  };
  if (!session.id) return <Modes />;
  const item = data?.items[0];
  return (
    <div className="review stack">
      <div className="row spread wrap">
        <div className="row wrap">
          <b>
            {session.seen} {t("просмотрено", "переглянуто", "reviewed")}
          </b>
          <small>
            {session.left} {t("осталось", "залишилося", "left")}
          </small>
          <small className="red">
            {bytes(session.bytes)}{" "}
            {session.target > 0 && "/ " + bytes(session.target)}
          </small>
          <small>
            {time(
              session.limit_s
                ? Math.max(0, session.limit_s - seconds)
                : seconds,
            )}
          </small>
        </div>
        <div className="row">
          <button
            title="Ctrl Z"
            disabled={!session.seen}
            onClick={() => mutate("undo")}
          >
            <Undo2 />
          </button>
          <button className="bordered" onClick={() => go("home")}>
            {t("Пауза", "Пауза", "Pause")}
          </button>
          <button className="soft" onClick={end}>
            {t("Завершить", "Завершити", "Finish")}
          </button>
        </div>
      </div>
      <progress
        value={session.seen}
        max={Math.max(1, session.left + session.seen)}
      />
      {stopped || !session.left ? (
        <>
          <Empty>
            {t("Сессия завершена", "Сесію завершено", "Session complete")} ·{" "}
            {session.seen} · {bytes(session.bytes)}
          </Empty>
          <button className="primary" onClick={end}>
            {t("Проверить выбранное", "Перевірити вибране", "Review selection")}
          </button>
        </>
      ) : (
        item && (
          <div
            className="deck"
            style={
              {
                "--mediaHeight": String(boot!.settings.ui.media || 32) + "vh",
              } as React.CSSProperties
            }
          >
            {data!.items
              .slice(1)
              .reverse()
              .map((f, i) => (
                <div
                  className={"back b" + (data!.items.length - i - 1)}
                  key={f.id}
                >
                  {f.name}
                </div>
              ))}
            <AnimatePresence mode="wait">
              <motion.div
                key={item.id}
                initial={{ opacity: 0.4, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ duration: 0.13 }}
              >
                <Card item={item} />
              </motion.div>
            </AnimatePresence>
          </div>
        )
      )}
    </div>
  );
}
