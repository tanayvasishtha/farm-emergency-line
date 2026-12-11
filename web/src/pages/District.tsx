import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { DownloadIcon, FlameIcon, MapIcon, HeartHandshakeIcon, FlaskConicalIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Shell } from "./Shell";

type Row = { type: string; district: string; lang: string; called108: boolean; at: string; lat?: number | null; lon?: number | null; ashaVillage?: string | null };
type Hotspot = { district: string; type: string; cases: number };
type Stats = { total: number; byType: Record<string, number>; byDistrict: Record<string, number>; hotspots: Hotspot[]; recent: Row[] };

const NAMES: Record<string, string> = {
  snake: "Snakebite", scorpion: "Scorpion sting", pesticide: "Pesticide", dog: "Dog bite", heat: "Heat stroke",
  chest: "Chest pain", stroke: "Stroke", bleeding: "Bleeding", burn: "Burns", fracture: "Fracture", drowning: "Drowning",
  shock: "Electric shock", seizure: "Fits", breathing: "Breathing", labour: "Labour", general: "General illness",
  unknown: "Not understood, sent to 108",
};
const COLOR: Record<string, string> = { snake: "#b91c1c", pesticide: "#7c3aed", scorpion: "#b45309", dog: "#0f766e", heat: "#ea580c", chest: "#be123c", burn: "#c2410c" };

// A clearly labelled sample week, generated in the browser and never stored,
// so the page can be shown when the free host's log has been reset.
function sampleWeek(): Stats {
  const places = [
    ["Ratnagiri", 17.0, 73.3], ["Ratnagiri", 17.5, 73.5], ["Ratnagiri", 17.75, 73.2], ["Nashik", 20.0, 73.8], ["Nashik", 20.5, 74.0],
    ["Pune", 18.15, 74.6], ["Pune", 19.2, 73.9], ["Kolhapur", 16.7, 74.25], ["Sangli", 16.85, 74.6], ["Solapur", 17.65, 75.9],
  ] as const;
  const types = ["snake", "snake", "snake", "pesticide", "scorpion", "dog", "heat", "chest", "burn", "general"];
  const rows: Row[] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 46; i++) {
    const [district, lat, lon] = places[Math.floor(rnd() * places.length)];
    const type = i < 5 ? "snake" : types[Math.floor(rnd() * types.length)];
    const d = i < 5 ? "Ratnagiri" : district;
    rows.push({
      type, district: d, lang: rnd() > 0.3 ? "mr" : "hi", called108: rnd() > 0.85,
      at: new Date(Date.now() - rnd() * 6.5 * 86400_000).toISOString(),
      lat: (i < 5 ? 17.5 : lat) + (rnd() - 0.5) * 0.2, lon: (i < 5 ? 73.5 : lon) + (rnd() - 0.5) * 0.2,
      ashaVillage: rnd() > 0.6 ? ["Kherdi", "Sawarde", "Dapoli", "Peth", "Junnar"][Math.floor(rnd() * 5)] : null,
    });
  }
  rows.sort((a, b) => b.at.localeCompare(a.at));
  const byType: Record<string, number> = {};
  const byDistrict: Record<string, number> = {};
  const counts: Record<string, number> = {};
  for (const r of rows) {
    byType[r.type] = (byType[r.type] || 0) + 1;
    byDistrict[r.district] = (byDistrict[r.district] || 0) + 1;
    counts[`${r.district}|${r.type}`] = (counts[`${r.district}|${r.type}`] || 0) + 1;
  }
  const hotspots = Object.entries(counts).filter(([, n]) => n >= 3).map(([k, n]) => ({ district: k.split("|")[0], type: k.split("|")[1], cases: n })).sort((a, b) => b.cases - a.cases);
  return { total: rows.length, byType, byDistrict, hotspots, recent: rows };
}

function toCsv(rows: Row[]) {
  const head = "time,emergency,district,language,asha_village,lat,lon,auto_108";
  const lines = rows.map((r) => [r.at, NAMES[r.type] ?? r.type, r.district, r.lang, r.ashaVillage ?? "", r.lat ?? "", r.lon ?? "", r.called108 ? "yes" : "no"].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","));
  return [head, ...lines].join("\n");
}

export default function District() {
  const [live, setLive] = useState<Stats | null>(null);
  const [sample, setSample] = useState(false);
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    const load = () => fetch("/api/stats").then((r) => r.json()).then(setLive).catch(() => {});
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, []);

  const stats = useMemo(() => (sample ? sampleWeek() : live), [sample, live]);

  useEffect(() => {
    if (!mapEl.current || map.current) return;
    map.current = L.map(mapEl.current, { zoomControl: true, attributionControl: true }).setView([18.6, 75.2], 6);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 12, attribution: "© OpenStreetMap" }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
  }, []);

  useEffect(() => {
    if (!layer.current) return;
    layer.current.clearLayers();
    for (const r of stats?.recent ?? []) {
      if (typeof r.lat !== "number" || typeof r.lon !== "number") continue;
      // A text node, not a string: Leaflet would render a string as HTML.
      const label = document.createElement("span");
      label.textContent = `${NAMES[r.type] ?? r.type} · ${r.district} · ${new Date(r.at).toLocaleDateString("en-IN")}`;
      L.circleMarker([r.lat, r.lon], { radius: 7, color: "#fff", weight: 1.5, fillColor: COLOR[r.type] ?? "#475569", fillOpacity: 0.85 })
        .bindTooltip(label)
        .addTo(layer.current);
    }
  }, [stats]);

  const download = () => {
    const blob = new Blob([toCsv(stats?.recent ?? [])], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `farm-emergency-cases-${new Date().toISOString().slice(0, 10)}${sample ? "-SAMPLE" : ""}.csv`;
    a.click();
  };

  const tiles = stats ? [["All cases", stats.total] as const, ...Object.entries(stats.byType).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => [NAMES[k] ?? k, v] as const)] : [];
  const ashaCases = (stats?.recent ?? []).filter((r) => r.ashaVillage).length;

  return (
    <Shell title="District view" subtitle="Cases logged by Farm Emergency Line">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto max-w-xl text-sm text-muted-foreground">
          Each use logs only the emergency type, district, language, time, location rounded to about 5 km, and the ASHA village if an ASHA worker used it. No audio and no words are stored.
        </p>
        <Button variant={sample ? "default" : "outline"} onClick={() => setSample((s) => !s)} className="rounded-xl">
          <FlaskConicalIcon />
          {sample ? "Showing sample week" : "Show sample week"}
        </Button>
        <Button variant="outline" onClick={download} className="rounded-xl">
          <DownloadIcon />
          Export CSV
        </Button>
      </div>
      {sample && <Badge className="w-fit bg-[var(--stop)] text-white">Sample data for demonstration, not real cases</Badge>}

      {stats && stats.hotspots.length > 0 && (
        <Card className="gap-2 border-[var(--stop)]/30 bg-[var(--stop-bg)] py-4 shadow-none">
          <CardHeader className="px-4">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-[var(--stop)]">
              <FlameIcon className="size-4" />
              Hotspots this week
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2 px-4">
            {stats.hotspots.slice(0, 6).map((h) => (
              <span key={h.district + h.type} className="rounded-full border border-[var(--stop)]/30 bg-white px-3 py-1.5 text-sm font-medium">
                {h.cases} × {NAMES[h.type] ?? h.type} in {h.district}
              </span>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {tiles.map(([label, value]) => (
          <Card key={label} className="gap-1 py-4 shadow-none">
            <CardContent className="px-4">
              <div className="text-3xl font-semibold tabular-nums">{value}</div>
              <div className="text-sm text-muted-foreground">{label}</div>
            </CardContent>
          </Card>
        ))}
        <Card className="gap-1 py-4 shadow-none">
          <CardContent className="px-4">
            <div className="flex items-center gap-1.5 text-3xl font-semibold tabular-nums">{ashaCases}</div>
            <div className="flex items-center gap-1 text-sm text-muted-foreground"><HeartHandshakeIcon className="size-3.5" />via ASHA workers</div>
          </CardContent>
        </Card>
      </div>

      <Card className="gap-2 overflow-hidden py-0 shadow-none">
        <div className="flex items-center gap-2 px-4 pt-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          <MapIcon className="size-4" />
          Case map
        </div>
        <div ref={mapEl} className="h-[380px] w-full" />
      </Card>

      <Card className="gap-2 py-4 shadow-none">
        <CardHeader className="px-4">
          <CardTitle className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Latest cases</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto px-4">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="py-2 pr-3 font-medium">Time</th>
                <th className="py-2 pr-3 font-medium">Emergency</th>
                <th className="py-2 pr-3 font-medium">District</th>
                <th className="py-2 pr-3 font-medium">ASHA village</th>
                <th className="py-2 pr-3 font-medium">Lang</th>
                <th className="py-2 font-medium">108 auto</th>
              </tr>
            </thead>
            <tbody>
              {!stats?.recent.length && (
                <tr>
                  <td colSpan={6} className="py-4 text-muted-foreground">
                    No cases yet. The free host resets this log after each deploy; use "Show sample week" to see a full view.
                  </td>
                </tr>
              )}
              {stats?.recent.slice(0, 40).map((r, i) => (
                <tr key={i} className="border-t">
                  <td className="py-2 pr-3 tabular-nums">{new Date(r.at).toLocaleString("en-IN")}</td>
                  <td className="py-2 pr-3">{NAMES[r.type] ?? r.type}</td>
                  <td className="py-2 pr-3">{r.district}</td>
                  <td className="py-2 pr-3">{r.ashaVillage ?? ""}</td>
                  <td className="py-2 pr-3">{r.lang}</td>
                  <td className="py-2">{r.called108 ? <Badge variant="destructive">yes</Badge> : "no"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </Shell>
  );
}
