import { Suspense, lazy, type ComponentType } from "react";
import Line from "./pages/Line";

// A tab left open across a deploy asks for files that no longer exist. Reload
// once to pick up the new build instead of showing a blank page.
function page(load: () => Promise<{ default: ComponentType }>) {
  return lazy(() =>
    load()
      .then((m) => {
        sessionStorage.removeItem("fel.reloaded");
        return m;
      })
      .catch((err) => {
        if (sessionStorage.getItem("fel.reloaded")) throw err;
        sessionStorage.setItem("fel.reloaded", "1");
        window.location.reload();
        return new Promise<never>(() => {});
      })
  );
}

// Only the emergency line loads up front; the other pages (and the map library)
// load when opened, so the first screen stays fast on a weak connection.
const District = page(() => import("./pages/District"));
const EvalPage = page(() => import("./pages/EvalPage"));
const About = page(() => import("./pages/About"));
const Phone = page(() => import("./pages/Phone"));
const Test = page(() => import("./pages/Test"));

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, "");
  const view =
    path === "/district" ? <District /> : path === "/eval" ? <EvalPage /> : path === "/about" ? <About /> : path === "/phone" ? <Phone /> : path === "/test" ? <Test /> : null;
  if (!view) return <Line />;
  return <Suspense fallback={<div className="p-8 text-muted-foreground">Loading…</div>}>{view}</Suspense>;
}
