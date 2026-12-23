import { create } from "zustand";
import type { Boot, Filters, Item, Settings } from "../types";
import { api } from "../services/api";
import { setLanguage } from "../locales";
type State = {
  boot?: Boot;
  page: string;
  collapsed: boolean;
  filters: Filters;
  preview?: Item;
  palette: boolean;
  notice: string;
  rev: number;
  setup: number;
};
export const useApp = create<State>(() => ({
  page: "home",
  collapsed: false,
  filters: {},
  palette: false,
  notice: "",
  rev: 0,
  setup: 0,
}));
export const set = useApp.setState;
export const go = (page: string, filters: Filters = {}) =>
  set({ page, filters, palette: false, preview: undefined });
let timer: number;
export function notify(e: unknown) {
  set({ notice: String(e) });
  clearTimeout(timer);
  timer = window.setTimeout(() => set({ notice: "" }), 6500);
}
let sequence = 0;
export async function refresh() {
  const order = ++sequence;
  const boot = await api<Boot>("boot");
  if (order !== sequence) return;
  setLanguage(String(boot.settings.ui.lang || "ru"));
  set((s) => ({
    boot,
    rev: s.rev + 1,
    setup: boot.initialized ? 0 : s.setup || 1,
  }));
}
export async function mutate(op: string, payload: object = {}) {
  const result = await api(op, payload);
  await refresh();
  if (op === "scan") {
    const p = useApp.getState().boot?.progress;
    if (p?.error && !p.stage) notify(p.error);
  }
  return result;
}
export const save = (settings: Settings) => mutate("save", { settings });
