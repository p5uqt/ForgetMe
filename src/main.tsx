import { createRoot } from "react-dom/client";
import { useEffect } from "react";
import { MotionConfig } from "motion/react";
import { useApp, set, refresh, notify, go } from "./stores/app";
import { Nav, Header } from "./layouts/Nav";
import { Scan, Onboarding } from "./components/Scan";
import { Preview } from "./components/Preview";
import { Dashboard } from "./pages/Dashboard";
import { Files, History, Palette, Timeline } from "./pages/Files";
import { Projects, Duplicates, DiskMap } from "./pages/Explore";
import { Review } from "./pages/Review";
import { Settings } from "./pages/Settings";
import "./assets/base.css";
import "./assets/app.css";
window.addEventListener("unhandledrejection", (e) => {
  notify(e.reason);
  e.preventDefault();
});
function App() {
  const { boot, page, preview, collapsed, notice, palette, setup, filters } =
    useApp();
  useEffect(() => {
    refresh();
    const key = (e: KeyboardEvent) => {
      const s = useApp.getState();
      if (s.setup) return;
      if (e.ctrlKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        set({ palette: !s.palette, preview: undefined });
      }
      if (e.key === "Escape") {
        if (s.palette || s.preview) set({ palette: false, preview: undefined });
        else if (s.page === "review") go("home");
        else
          document.querySelector<HTMLButtonElement>(".overlay .close")?.click();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    const ui = boot?.settings.ui;
    if (!ui) return;
    const root = document.documentElement;
    root.dataset.theme = String(ui.theme || "dark");
    root.dataset.motion = String(ui.motion !== false);
    root.style.fontSize = (14 * Number(ui.scale || 100)) / 100 + "px";
    root.style.setProperty(
      "--accent",
      String(ui.accent || (ui.theme === "light" ? "#7153c8" : "#a78bfa")),
    );
  }, [boot]);
  const pages: Record<string, React.ReactNode> = {
    home: <Dashboard />,
    stats: <Dashboard stats />,
    review: <Review key={boot?.session.id} />,
    history: <History />,
    settings: <Settings />,
    projects: <Projects />,
    duplicates: <Duplicates />,
    map: <DiskMap />,
    timeline: <Timeline />,
  };
  return (
    <MotionConfig
      reducedMotion={boot?.settings.ui.motion === false ? "always" : "user"}
    >
      {boot ? (
        setup ? (
          <Onboarding />
        ) : (
          <div className={"shell " + (collapsed ? "mini" : "")}>
            <Nav />
            <main>
              <Header />
              <Scan />
              <div className="content" key={page + JSON.stringify(filters)}>
                {pages[page] || <Files />}
              </div>
            </main>
            {preview && <Preview item={preview} />} {palette && <Palette />}
          </div>
        )
      ) : (
        <div className="welcome">
          <img width={70} src="/logo.svg" />
        </div>
      )}
      {notice && (
        <div
          className="toast"
          role="status"
          onClick={() => set({ notice: "" })}
        >
          {notice}
        </div>
      )}
    </MotionConfig>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
