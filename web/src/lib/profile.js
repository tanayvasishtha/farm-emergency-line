// What a family saves once, on this phone only (localStorage): up to two people
// to tell in an emergency, ASHA mode, and big text. Nothing here leaves the
// phone except the ASHA village, which tags logged cases for the district view.

const KEY = "fel.profile";

export const emptyProfile = () => ({
  contacts: [
    { name: "", phone: "" },
    { name: "", phone: "" },
  ],
  asha: { on: false, name: "", village: "" },
  bigText: false,
  setupSeen: false,
});

export function loadProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    return saved ? { ...emptyProfile(), ...saved } : emptyProfile();
  } catch {
    return emptyProfile();
  }
}

export function saveProfile(p) {
  localStorage.setItem(KEY, JSON.stringify(p));
}

// Indian mobile numbers to the 91XXXXXXXXXX form wa.me and tel: expect.
export function normalisePhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 10) return "91" + digits;
  if (digits.length === 12 && digits.startsWith("91")) return digits;
  if (digits.length === 11 && digits.startsWith("0")) return "91" + digits.slice(1);
  return digits.length >= 10 ? digits : "";
}

export function savedContacts(p) {
  return (p?.contacts || []).filter((c) => normalisePhone(c.phone)).map((c) => ({ ...c, wa: normalisePhone(c.phone) }));
}

export function applyBigText(on) {
  document.documentElement.style.fontSize = on ? "19px" : "";
}
