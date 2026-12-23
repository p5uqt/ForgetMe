import {
  LayoutDashboard,
  Layers3,
  History,
  Files,
  HardDrive,
  Download,
  FolderGit2,
  ChartNoAxesCombined,
  ChartPie,
  Star,
  Trash2,
  Settings2,
  PanelLeftClose,
  PanelLeftOpen,
  Hourglass,
  CalendarRange,
  Search,
  Ellipsis,
  ScanLine,
  Command,
} from "lucide-react";
import { go, set, useApp, mutate } from "../stores/app";
import { t } from "../locales";
export const navigation = () =>
  [
    ["home", LayoutDashboard, t("Обзор", "Огляд", "Overview")],
    ["review", Layers3, t("Разбор файлов", "Розбір файлів", "Review")],
    ["forgotten", Hourglass, t("Забытые файлы", "Забуті файли", "Forgotten")],
    ["duplicates", Files, t("Дубликаты", "Дублікати", "Duplicates")],
    ["large", HardDrive, t("Большие файлы", "Великі файли", "Large files")],
    ["downloads", Download, t("Загрузки", "Завантаження", "Downloads")],
    [
      "projects",
      FolderGit2,
      t("Заброшенные проекты", "Занедбані проєкти", "Idle projects"),
    ],
    ["map", ChartPie, t("Карта диска", "Карта диска", "Disk map")],
    ["stats", ChartNoAxesCombined, t("Статистика", "Статистика", "Statistics")],
    ["timeline", CalendarRange, t("Археология", "Археологія", "Archaeology")],
    ["history", History, t("История", "Історія", "History")],
    ["favorite", Star, t("Избранное", "Обране", "Favorites")],
    ["pending", Trash2, t("Корзина", "Кошик", "Trash")],
    ["settings", Settings2, t("Настройки", "Налаштування", "Settings")],
  ] as const;
export function Brand() {
  return (
    <div className="brand">
      <img src="/logo.svg" width={34} />
      <strong>ForgetMe</strong>
    </div>
  );
}
export function Nav() {
  const { page, collapsed, boot } = useApp();
  return (
    <aside>
      <Brand />
      <nav>
        {navigation().map(([key, Icon, name], i) => (
          <button
            key={key}
            title={name}
            className={
              (key === page ? "active " : "") + (i === 11 ? "bottom" : "")
            }
            onClick={() => go(key)}
          >
            <Icon />
            <span>{name}</span>
            {key === "pending" && !!boot?.session.pending && (
              <small>{boot.session.pending}</small>
            )}
          </button>
        ))}
      </nav>
      <footer>
        <small>v0.1.0</small>
        <button
          title={t("Панель", "Панель", "Sidebar")}
          onClick={() => set({ collapsed: !collapsed })}
        >
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
        </button>
      </footer>
    </aside>
  );
}
export function Header() {
  const { page, boot } = useApp();
  const busy = !!boot?.progress.stage;
  return (
    <header>
      <h1>
        {navigation().find((n) => n[0] === page)?.[2] ||
          t("Все файлы", "Усі файли", "All files")}
      </h1>
      <button className="search" onClick={() => set({ palette: true })}>
        <Search />
        {t("Поиск файлов", "Пошук файлів", "Search files")}
        <kbd>Ctrl K</kbd>
      </button>
      <span className="status">
        <i className={busy ? "busy" : ""} />
        {busy
          ? t("Сканирование", "Сканування", "Scanning")
          : t("Готово", "Готово", "Ready")}
      </span>
      <button
        className="soft"
        disabled={busy}
        onClick={() =>
          boot?.settings.roots.length ? mutate("scan") : go("settings")
        }
      >
        <ScanLine />
        {t("Сканировать", "Сканувати", "Scan")}
      </button>
      <button
        title={t("Команды", "Команди", "Commands")}
        onClick={() => set({ palette: true })}
      >
        {page === "review" ? <Command /> : <Ellipsis />}
      </button>
    </header>
  );
}
