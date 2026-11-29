import type { ReactNode } from "react";

export function Shell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="min-h-full bg-background text-foreground">
      <header className="flex items-center justify-between gap-3 bg-[oklch(0.255_0.03_135)] px-4 py-3 text-[oklch(0.97_0.012_85)]">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-3 rounded-full bg-primary" />
          <div className="leading-tight">
            <h1 className="text-base font-semibold">{title}</h1>
            <p className="text-xs opacity-70">{subtitle}</p>
          </div>
        </div>
        <a href="/" className="text-sm underline underline-offset-4">
          Open the line
        </a>
      </header>
      <main className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6">{children}</main>
    </div>
  );
}
