"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { isAppSuperAdmin } from "@/lib/super-admin";

type FamilySummary = {
  login: string;
  displayFamilie: string;
  memberCount: number;
  brugerRecordId: string | null;
  workshopsTilmeldt: boolean;
};

type MemberRow = {
  recordId: string;
  navn: string;
  alder: number | null;
  type: string | null;
  workshop1: string;
  workshop2: string;
  workshop3: string;
  workshop4: string;
  voksen: string;
  ledsager1: string;
  ledsager2: string;
  ledsager3: string;
  ledsager4: string;
  markedDelete: boolean;
};

type WorkshopOptions = {
  workshop1: string[];
  workshop2: string[];
  workshop3: string[];
  workshop4: string[];
  voksen: string[];
};

const SLOT_LABELS: Record<keyof WorkshopOptions, string> = {
  workshop1: "WS 1",
  workshop2: "WS 2",
  workshop3: "WS 3",
  workshop4: "WS 4",
  voksen: "Voksen",
};

function memberFromApi(m: {
  recordId: string;
  navn: string;
  alder: number | null;
  type?: string | null;
  workshop1: string | null;
  workshop2: string | null;
  workshop3: string | null;
  workshop4: string | null;
  voksen: string | null;
  ledsager1: string | null;
  ledsager2: string | null;
  ledsager3: string | null;
  ledsager4: string | null;
}): MemberRow {
  const pick = (v: string | null) => v ?? "";
  return {
    recordId: m.recordId,
    navn: m.navn,
    alder: m.alder,
    type: m.type ?? null,
    workshop1: pick(m.workshop1),
    workshop2: pick(m.workshop2),
    workshop3: pick(m.workshop3),
    workshop4: pick(m.workshop4),
    voksen: pick(m.voksen),
    ledsager1: pick(m.ledsager1),
    ledsager2: pick(m.ledsager2),
    ledsager3: pick(m.ledsager3),
    ledsager4: pick(m.ledsager4),
    markedDelete: false,
  };
}

export default function SuperAdminFamiliesPage() {
  const router = useRouter();
  const { email, isAuthReady, isAdmin } = useAuth();
  const isSuperAdmin = isAppSuperAdmin(email);

  const [families, setFamilies] = useState<FamilySummary[]>([]);
  const [filter, setFilter] = useState("");
  const [selectedLogin, setSelectedLogin] = useState<string | null>(null);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [workshopOptions, setWorkshopOptions] = useState<WorkshopOptions | null>(null);
  const [newNavn, setNewNavn] = useState("");
  const [newAlder, setNewAlder] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthReady) return;
    if (!email || !isAdmin || !isSuperAdmin) {
      router.replace("/");
    }
  }, [isAuthReady, email, isAdmin, isSuperAdmin, router]);

  const loadFamilies = useCallback(async () => {
    if (!email) return;
    setLoadingList(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/families?email=${encodeURIComponent(email)}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || res.statusText);
      setFamilies(Array.isArray(data.families) ? data.families : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunne ikke hente familier");
    } finally {
      setLoadingList(false);
    }
  }, [email]);

  const loadWorkshopOptions = useCallback(async () => {
    try {
      const res = await fetch("/api/workshop-options");
      const data = await res.json();
      if (!res.ok) return;
      setWorkshopOptions({
        workshop1: data.workshop1 ?? [],
        workshop2: data.workshop2 ?? [],
        workshop3: data.workshop3 ?? [],
        workshop4: data.workshop4 ?? [],
        voksen: data.voksen ?? [],
      });
    } catch {
      // ignore
    }
  }, []);

  const loadFamilyDetail = useCallback(
    async (login: string) => {
      if (!email) return;
      setLoadingDetail(true);
      setError(null);
      setMessage(null);
      setNewNavn("");
      setNewAlder("");
      try {
        const res = await fetch(
          `/api/admin/families/${encodeURIComponent(login)}?email=${encodeURIComponent(email)}`,
          { cache: "no-store" }
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || res.statusText);
        const list = Array.isArray(data.members) ? data.members : [];
        setMembers(list.map(memberFromApi));
        setSelectedLogin(data.login || login);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Kunne ikke hente familie");
        setMembers([]);
      } finally {
        setLoadingDetail(false);
      }
    },
    [email]
  );

  useEffect(() => {
    if (!isAuthReady || !isSuperAdmin || !email) return;
    void loadFamilies();
    void loadWorkshopOptions();
  }, [isAuthReady, isSuperAdmin, email, loadFamilies, loadWorkshopOptions]);

  const filteredFamilies = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return families;
    return families.filter(
      (f) =>
        f.displayFamilie.toLowerCase().includes(q) || f.login.toLowerCase().includes(q)
    );
  }, [families, filter]);

  function updateMember(recordId: string, patch: Partial<MemberRow>) {
    setMembers((prev) =>
      prev.map((m) => (m.recordId === recordId ? { ...m, ...patch } : m))
    );
  }

  function toggleDeleteMember(recordId: string) {
    setMembers((prev) =>
      prev.map((m) =>
        m.recordId === recordId ? { ...m, markedDelete: !m.markedDelete } : m
      )
    );
  }

  async function handleSave() {
    if (!email || !selectedLogin) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const deleteRecordIds = members.filter((m) => m.markedDelete).map((m) => m.recordId);
      const patches = members
        .filter((m) => !m.markedDelete)
        .map((m) => ({
          recordId: m.recordId,
          navn: m.navn,
          alder: m.alder,
          type: m.type,
          workshop1: m.workshop1,
          workshop2: m.workshop2,
          workshop3: m.workshop3,
          workshop4: m.workshop4,
          voksen: m.voksen,
          ledsager1: m.ledsager1,
          ledsager2: m.ledsager2,
          ledsager3: m.ledsager3,
          ledsager4: m.ledsager4,
        }));

      const newMembers: { navn: string; alder: number }[] = [];
      const navn = newNavn.trim();
      const alderNum = parseInt(newAlder.trim(), 10);
      if (navn) {
        if (!Number.isFinite(alderNum) || alderNum < 0 || alderNum > 120) {
          throw new Error("Angiv gyldig alder for ny person, eller lad felterne være tomme.");
        }
        newMembers.push({ navn, alder: alderNum });
      }

      const res = await fetch(`/api/admin/families/${encodeURIComponent(selectedLogin)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          members: patches,
          newMembers,
          deleteRecordIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || res.statusText);

      setMessage(
        `Gemt (${data.updated ?? 0} opdateret, ${data.created ?? 0} tilføjet, ${data.deleted ?? 0} slettet).`
      );
      const list = Array.isArray(data.members) ? data.members : [];
      setMembers(list.map(memberFromApi));
      setNewNavn("");
      setNewAlder("");
      await loadFamilies();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunne ikke gemme");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteFamily() {
    if (!email || !selectedLogin) return;
    const summary = families.find((f) => f.login === selectedLogin);
  const label = summary?.displayFamilie || selectedLogin;
    if (
      !window.confirm(
        `Slet hele familien «${label}»? Deltagere og login i Brugere fjernes. Dette kan ikke fortrydes.`
      )
    ) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/families/${encodeURIComponent(selectedLogin)}?email=${encodeURIComponent(email)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || res.statusText);
      setSelectedLogin(null);
      setMembers([]);
      setMessage(`Familien «${label}» er slettet.`);
      await loadFamilies();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunne ikke slette familie");
    } finally {
      setSaving(false);
    }
  }

  if (!isAuthReady || !isSuperAdmin) {
    return null;
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-6">
      <header className="mb-6">
        <h1 className="text-2xl font-bold text-slate-800">Familier (super-admin)</h1>
        <p className="mt-1 text-sm text-slate-600">
          Ret navne, alder og workshopvalg. Slet enkeltpersoner med «Marker slet» og gem — eller slet hele
          familien.
        </p>
      </header>

      {error && (
        <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      )}
      {message && (
        <div className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{message}</div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,280px)_1fr]">
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <label className="mb-2 block text-xs font-medium text-slate-600" htmlFor="family-filter">
            Søg
          </label>
          <input
            id="family-filter"
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Navn eller login"
            className="mb-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          {loadingList && <p className="text-sm text-slate-500">Henter familier…</p>}
          <ul className="max-h-[60vh] space-y-1 overflow-y-auto text-sm">
            {filteredFamilies.map((f) => {
              const active = selectedLogin === f.login;
              return (
                <li key={f.login}>
                  <button
                    type="button"
                    onClick={() => void loadFamilyDetail(f.login)}
                    className={`w-full rounded-lg px-3 py-2 text-left transition-colors ${
                      active
                        ? "bg-amber-100 font-medium text-amber-950"
                        : "hover:bg-slate-50 text-slate-800"
                    }`}
                  >
                    <span className="block truncate">{f.displayFamilie}</span>
                    <span className="text-xs text-slate-500">
                      {f.login} · {f.memberCount} pers.
                      {f.workshopsTilmeldt ? " · tilmeldt" : ""}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          {!selectedLogin && (
            <p className="text-sm text-slate-500">Vælg en familie i listen til venstre.</p>
          )}
          {selectedLogin && loadingDetail && (
            <p className="text-sm text-slate-500">Henter deltagere…</p>
          )}
          {selectedLogin && !loadingDetail && (
            <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-slate-800">{selectedLogin}</h2>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={saving}
                    className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-white hover:bg-amber-600 disabled:opacity-50"
                  >
                    {saving ? "Gemmer…" : "Gem ændringer"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteFamily()}
                    disabled={saving}
                    className="rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    Slet familie
                  </button>
                </div>
              </div>

              <div className="space-y-6">
                {members.map((m) => (
                  <article
                    key={m.recordId}
                    className={`rounded-lg border p-4 ${
                      m.markedDelete ? "border-red-200 bg-red-50/50 opacity-70" : "border-slate-200"
                    }`}
                  >
                    <div className="mb-3 flex flex-wrap items-end gap-3">
                      <MotionlessField label="Navn" className="min-w-[120px] flex-1">
                        <input
                          value={m.navn}
                          disabled={m.markedDelete}
                          onChange={(e) => updateMember(m.recordId, { navn: e.target.value })}
                          className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
                        />
                      </MotionlessField>
                      <MotionlessField label="Alder" className="w-20">
                        <input
                          type="number"
                          min={0}
                          max={120}
                          disabled={m.markedDelete}
                          value={m.alder ?? ""}
                          onChange={(e) => {
                            const raw = e.target.value;
                            updateMember(m.recordId, {
                              alder: raw === "" ? null : parseInt(raw, 10),
                            });
                          }}
                          className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
                        />
                      </MotionlessField>
                      <MotionlessField label="Type" className="w-28">
                        <select
                          disabled={m.markedDelete}
                          value={m.type ?? ""}
                          onChange={(e) => updateMember(m.recordId, { type: e.target.value || null })}
                          className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
                        >
                          <option value="">—</option>
                          <option value="Barn">Barn</option>
                          <option value="Voksen">Voksen</option>
                        </select>
                      </MotionlessField>
                      <button
                        type="button"
                        onClick={() => toggleDeleteMember(m.recordId)}
                        className="text-sm text-red-700 underline"
                      >
                        {m.markedDelete ? "Fortryd slet" : "Marker slet"}
                      </button>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {(Object.keys(SLOT_LABELS) as (keyof WorkshopOptions)[]).map((slot) => (
                        <MotionlessField key={slot} label={SLOT_LABELS[slot]}>
                          <select
                            disabled={m.markedDelete}
                            value={m[slot]}
                            onChange={(e) => updateMember(m.recordId, { [slot]: e.target.value })}
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
                          >
                            <option value="">—</option>
                            {(workshopOptions?.[slot] ?? []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                            {m[slot] &&
                              !(workshopOptions?.[slot] ?? []).includes(m[slot]) && (
                                <option value={m[slot]}>{m[slot]}</option>
                              )}
                          </select>
                        </MotionlessField>
                      ))}
                    </div>

                    <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      {(["ledsager1", "ledsager2", "ledsager3", "ledsager4"] as const).map((key, i) => (
                        <MotionlessField key={key} label={`Ledsager ${i + 1}`}>
                          <input
                            disabled={m.markedDelete}
                            value={m[key]}
                            onChange={(e) => updateMember(m.recordId, { [key]: e.target.value })}
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
                            placeholder="Evt. ekstern ledsager"
                          />
                        </MotionlessField>
                      ))}
                    </div>
                  </article>
                ))}
              </div>

              <div className="mt-6 rounded-lg border border-dashed border-slate-300 p-4">
                <h3 className="mb-2 text-sm font-semibold text-slate-800">Tilføj person</h3>
                <div className="flex flex-wrap gap-3">
                  <input
                    value={newNavn}
                    onChange={(e) => setNewNavn(e.target.value)}
                    placeholder="Fornavn"
                    className="rounded border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    value={newAlder}
                    onChange={(e) => setNewAlder(e.target.value)}
                    placeholder="Alder"
                    type="number"
                    min={0}
                    max={120}
                    className="w-24 rounded border border-slate-300 px-3 py-2 text-sm"
                  />
                  <p className="text-xs text-slate-500 self-center">
                    Gem ændringer for at oprette personen.
                  </p>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  );
}

function MotionlessField({
  label,
  children,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`block text-xs text-slate-600 ${className}`}>
      <span className="mb-0.5 block font-medium">{label}</span>
      {children}
    </label>
  );
}