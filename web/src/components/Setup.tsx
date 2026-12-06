import { useEffect, useState } from "react";
import { XIcon, DownloadIcon, Share2Icon, UsersIcon, HeartHandshakeIcon, TypeIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { normalisePhone, saveProfile, applyBigText } from "@/lib/profile.js";

type Contact = { name: string; phone: string };
export type Profile = {
  contacts: Contact[];
  asha: { on: boolean; name: string; village: string };
  bigText: boolean;
  setupSeen: boolean;
};
type UiText = Record<string, any>;

// Chrome's install prompt, kept from the moment the page loads.
type InstallEvent = Event & { prompt: () => Promise<void> };
let installEvent: InstallEvent | null = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installEvent = e as InstallEvent;
});

export function Setup({ open, onClose, profile, onSave, ui }: { open: boolean; onClose: () => void; profile: Profile; onSave: (p: Profile) => void; ui: UiText | undefined }) {
  const [draft, setDraft] = useState<Profile>(profile);
  const [canInstall, setCanInstall] = useState(Boolean(installEvent));

  useEffect(() => {
    if (open) {
      setDraft(profile);
      setCanInstall(Boolean(installEvent));
    }
  }, [open, profile]);

  if (!open || !ui) return null;

  const setContact = (i: number, key: keyof Contact, value: string) =>
    setDraft((d) => ({ ...d, contacts: d.contacts.map((c, j) => (j === i ? { ...c, [key]: value } : c)) }));

  const save = () => {
    const next = { ...draft, setupSeen: true };
    saveProfile(next);
    applyBigText(next.bigText);
    onSave(next);
    onClose();
  };

  const share = async () => {
    const url = window.location.origin + "/";
    const text = `${ui.shareText}\n${url}`;
    if (navigator.share) {
      await navigator.share({ title: "Farm Emergency Line", text: ui.shareText, url }).catch(() => {});
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
    }
  };

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    installEvent = null;
    setCanInstall(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-sm sm:items-center" role="dialog" aria-modal="true" aria-label={ui.setupTitle}>
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-background p-5 shadow-2xl sm:rounded-[28px]">
        <div className="mb-1 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">{ui.setupTitle}</h2>
            <p className="text-sm text-muted-foreground">{ui.setupLead}</p>
          </div>
          <button onClick={onClose} aria-label={ui.close} className="grid size-9 place-items-center rounded-full hover:bg-muted">
            <XIcon className="size-5" />
          </button>
        </div>

        <div className="mt-4 flex flex-col gap-4">
          {[0, 1].map((i) => (
            <fieldset key={i} className="rounded-2xl border bg-card p-3">
              <legend className="flex items-center gap-1.5 px-1 text-sm font-semibold">
                <UsersIcon className="size-4" />
                {i === 0 ? ui.family1 : ui.family2}
              </legend>
              <div className="grid grid-cols-[1fr_1.2fr] gap-2">
                <input
                  value={draft.contacts[i]?.name ?? ""}
                  onChange={(e) => setContact(i, "name", e.target.value)}
                  placeholder={ui.nameLabel}
                  aria-label={`${i === 0 ? ui.family1 : ui.family2} ${ui.nameLabel}`}
                  className="h-11 min-w-0 rounded-xl border bg-background px-3"
                />
                <input
                  value={draft.contacts[i]?.phone ?? ""}
                  onChange={(e) => setContact(i, "phone", e.target.value)}
                  placeholder={ui.phoneLabel}
                  inputMode="tel"
                  aria-label={`${i === 0 ? ui.family1 : ui.family2} ${ui.phoneLabel}`}
                  className={cn(
                    "h-11 min-w-0 rounded-xl border bg-background px-3",
                    draft.contacts[i]?.phone && !normalisePhone(draft.contacts[i].phone) && "border-destructive"
                  )}
                />
              </div>
            </fieldset>
          ))}

          <label className="flex items-center gap-3 rounded-2xl border bg-card p-3">
            <input type="checkbox" className="size-5 accent-[oklch(0.56_0.18_40)]" checked={draft.asha.on} onChange={(e) => setDraft((d) => ({ ...d, asha: { ...d.asha, on: e.target.checked } }))} />
            <HeartHandshakeIcon className="size-4" />
            <span className="text-sm font-medium">{ui.ashaMode}</span>
          </label>
          {draft.asha.on && (
            <div className="-mt-2 grid grid-cols-2 gap-2">
              <input value={draft.asha.name} onChange={(e) => setDraft((d) => ({ ...d, asha: { ...d.asha, name: e.target.value } }))} placeholder={ui.ashaName} className="h-11 min-w-0 rounded-xl border bg-card px-3" />
              <input value={draft.asha.village} onChange={(e) => setDraft((d) => ({ ...d, asha: { ...d.asha, village: e.target.value } }))} placeholder={ui.ashaVillage} className="h-11 min-w-0 rounded-xl border bg-card px-3" />
            </div>
          )}

          <label className="flex items-center gap-3 rounded-2xl border bg-card p-3">
            <input type="checkbox" className="size-5 accent-[oklch(0.56_0.18_40)]" checked={draft.bigText} onChange={(e) => setDraft((d) => ({ ...d, bigText: e.target.checked }))} />
            <TypeIcon className="size-4" />
            <span className="text-sm font-medium">{ui.bigText}</span>
          </label>

          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-12 rounded-2xl" onClick={share}>
              <Share2Icon />
              <span className="truncate">{ui.shareParents}</span>
            </Button>
            <Button variant="outline" className="h-12 rounded-2xl" onClick={install} disabled={!canInstall}>
              <DownloadIcon />
              <span className="truncate">{ui.install}</span>
            </Button>
          </div>

          <Button className="h-12 rounded-2xl text-base" onClick={save}>
            {ui.save}
          </Button>
        </div>
      </div>
    </div>
  );
}
