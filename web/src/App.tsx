import { Suspense, lazy } from "react";
import Line from "./pages/Line";

// Only the emergency line loads up front; the other pages (and the map library)
// load when opened, so the first screen stays fast on a weak connection.
const District = lazy(() => import("./pages/District"));
const EvalPage = lazy(() => import("./pages/EvalPage"));
const About = lazy(() => import("./pages/About"));
const Phone = lazy(() => import("./pages/Phone"));
const Test = lazy(() => import("./pages/Test"));

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, "");
  const page =
    path === "/district" ? <District /> : path === "/eval" ? <EvalPage /> : path === "/about" ? <About /> : path === "/phone" ? <Phone /> : path === "/test" ? <Test /> : null;
  if (!page) return <Line />;
  return <Suspense fallback={<div className="p-8 text-muted-foreground">Loading…</div>}>{page}</Suspense>;
}
