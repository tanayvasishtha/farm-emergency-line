import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Shell } from "./Shell";

type Row = { type: string; district: string; lang: string; called108: boolean; at: string };
type Stats = { total: number; byType: Record<string, number>; byDistrict: Record<string, number>; recent: Row[] };

const NAMES: Record<string, string> = {
  snake: "Snakebite",
  scorpion: "Scorpion sting",
  pesticide: "Pesticide",
  dog: "Dog bite",
  heat: "Heat stroke",
  unknown: "Not understood, sent to 108",
};

export default function District() {
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    const load = () => fetch("/api/stats").then((r) => r.json()).then(setStats).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  const tiles = stats ? [["All cases", stats.total] as const, ...Object.entries(stats.byType).map(([k, v]) => [NAMES[k] ?? k, v] as const)] : [];

  return (
    <Shell title="District view" subtitle="Cases logged by Farm Emergency Line">
      <p className="text-sm text-muted-foreground">
        Each use logs only the emergency type, district, language, time and whether 108 was auto-dialled. No audio and no words are stored.
        Snakebite is a notifiable disease in Maharashtra, so this log gives the district health office a same-day signal.
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {tiles.map(([label, value]) => (
          <Card key={label} className="gap-1 py-4 shadow-none">
            <CardContent className="px-4">
              <div className="text-3xl font-semibold tabular-nums">{value}</div>
              <div className="text-sm text-muted-foreground">{label}</div>
            </CardContent>
          </Card>
        ))}
      </div>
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
                <th className="py-2 pr-3 font-medium">Lang</th>
                <th className="py-2 font-medium">108 auto</th>
              </tr>
            </thead>
            <tbody>
              {!stats?.recent.length && (
                <tr>
                  <td colSpan={5} className="py-4 text-muted-foreground">
                    No cases yet.
                  </td>
                </tr>
              )}
              {stats?.recent.map((r, i) => (
                <tr key={i} className="border-t">
                  <td className="py-2 pr-3 tabular-nums">{new Date(r.at).toLocaleString("en-IN")}</td>
                  <td className="py-2 pr-3">{NAMES[r.type] ?? r.type}</td>
                  <td className="py-2 pr-3">{r.district}</td>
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
