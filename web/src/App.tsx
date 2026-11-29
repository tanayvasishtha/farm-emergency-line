import Line from "./pages/Line";
import District from "./pages/District";
import EvalPage from "./pages/EvalPage";

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, "");
  if (path === "/district") return <District />;
  if (path === "/eval") return <EvalPage />;
  return <Line />;
}
