"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useFamily } from "@/context/FamilyContext";
import { useAuth } from "@/context/AuthContext";
import { familyDisplayName } from "@/lib/family-display";

interface FamilyMember {
  navn: string;
  workshop1: string | null;
  workshop2: string | null;
  workshop3: string | null;
  workshop4: string | null;
  voksen: string | null;
  ledsager1?: string | null;
  ledsager2?: string | null;
  ledsager3?: string | null;
  ledsager4?: string | null;
  aftengrupper: string | null;
  bornegrupper: string | null;
}

const LEDSAGER_BY_WORKSHOP_SLOT: Record<
  "workshop1" | "workshop2" | "workshop3" | "workshop4",
  keyof Pick<FamilyMember, "ledsager1" | "ledsager2" | "ledsager3" | "ledsager4">
> = {
  workshop1: "ledsager1",
  workshop2: "ledsager2",
  workshop3: "ledsager3",
  workshop4: "ledsager4",
};

function participantDisplayName(member: FamilyMember, slot: keyof typeof LEDSAGER_BY_WORKSHOP_SLOT): string {
  const escort = member[LEDSAGER_BY_WORKSHOP_SLOT[slot]]?.trim();
  return escort ? `${member.navn} (${escort})` : member.navn;
}

interface AdminAssignedWorkshop {
  slot: "workshop1" | "workshop2" | "workshop3" | "workshop4" | "voksen";
  workshopName: string;
  count: number;
  roles: ("underviser" | "hjaelper" | "alle")[];
  underviser: string | null;
  hjaelpere: string | null;
  lokale: string | null;
}

interface BornegruppeOverviewBlock {
  gruppeNavn: string;
  familyFirstNames: string[];
  otherFirstNames: string[];
}

const WORKSHOP_LABELS: Record<string, string> = {
  workshop1: "Workshop 1",
  workshop2: "Workshop 2",
  workshop3: "Workshop 3",
  workshop4: "Workshop 4",
  voksen: "Workshop Forældre",
};

export default function TilmeldtePage() {
  const searchParams = useSearchParams();
  const rettelserLukket = searchParams.get("rettelser") === "lukket";
  const { selectedFamily, isKursusleder } = useFamily();
  const { email, familyName, adminNavn, setAuth } = useAuth();
  const [workshopEditsAllowed, setWorkshopEditsAllowed] = useState(false);
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [familieloebInfo, setFamilieloebInfo] = useState<{ holdnavn: string; membersText: string; message: string } | null>(null);
  const [familieloebLoading, setFamilieloebLoading] = useState(false);
  const [myWorkshops, setMyWorkshops] = useState<AdminAssignedWorkshop[]>([]);
  const [myWorkshopsLoading, setMyWorkshopsLoading] = useState(false);
  const [bornegruppeOverview, setBornegruppeOverview] = useState<BornegruppeOverviewBlock[]>([]);

  const familyLabel = familyDisplayName(email, familyName, isKursusleder);
  /** Brugernavn / familie til API (fx login «Hygge»). */
  const familyLogin =
    !isKursusleder && (email?.trim() || familyName?.trim())
      ? (email?.trim() || familyName?.trim() || null)
      : null;

  useEffect(() => {
    if (isKursusleder) return;
    let cancelled = false;
    fetch("/api/workshop-edits-settings", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled) setWorkshopEditsAllowed(Boolean(data?.editsAllowed));
      })
      .catch(() => {
        if (!cancelled) setWorkshopEditsAllowed(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isKursusleder]);

  useEffect(() => {
    if (!familyLogin) return;
    let cancelled = false;
    void fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "status", brugernavn: familyLogin }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.email) return;
        setAuth(
          data.email,
          data.familyName ?? data.email,
          Boolean(data.needsWorkshopRegistration),
          Boolean(data.isAdmin),
          data.adminNavn ?? null
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [familyLogin, setAuth]);

  useEffect(() => {
    if (isKursusleder) {
      if (!email) return;
      setMyWorkshopsLoading(true);
      setError(null);
      fetch(`/api/my-workshops?email=${encodeURIComponent(email)}`)
        .then((res) => {
          if (!res.ok) {
            return res.json().then((body) => {
              throw new Error(body.error || res.statusText);
            });
          }
          return res.json();
        })
        .then((data) => setMyWorkshops(Array.isArray(data?.workshops) ? data.workshops : []))
        .catch((err) => setError(err.message))
        .finally(() => setMyWorkshopsLoading(false));
    }
  }, [isKursusleder, email]);

  useEffect(() => {
    if (!familyLogin) {
      setMembers([]);
      return;
    }
    setLoadingMembers(true);
    setError(null);
    const logins = Array.from(
      new Set([email?.trim(), familyName?.trim(), familyLogin].filter(Boolean))
    ) as string[];

    const load = async () => {
      for (const login of logins) {
        const res = await fetch(`/api/families/email?email=${encodeURIComponent(login)}`, {
          cache: "no-store",
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(typeof body?.error === "string" ? body.error : res.statusText);
        }
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          setMembers(data);
          return;
        }
      }
      setMembers([]);
    };

    void load()
      .catch((err) => setError(err instanceof Error ? err.message : "Fejl"))
      .finally(() => setLoadingMembers(false));
  }, [familyLogin, email, familyName]);

  useEffect(() => {
    if (!familyLogin) {
      setBornegruppeOverview([]);
      return;
    }
    fetch(`/api/bornegrupper?email=${encodeURIComponent(familyLogin)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setBornegruppeOverview(Array.isArray(data?.groups) ? data.groups : []))
      .catch(() => setBornegruppeOverview([]));
  }, [familyLogin]);

  useEffect(() => {
    if (!familyLogin) {
      setFamilieloebInfo(null);
      return;
    }
    setFamilieloebLoading(true);
    fetch(`/api/familieloeb?email=${encodeURIComponent(familyLogin)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.holdnavn && data?.membersText) {
          setFamilieloebInfo(data);
        } else {
          setFamilieloebInfo(null);
        }
      })
      .catch(() => setFamilieloebInfo(null))
      .finally(() => setFamilieloebLoading(false));
  }, [familyLogin]);

  const familieloebFamiliesForDisplay = useMemo(() => {
    if (!familieloebInfo?.membersText) return [];
    return familieloebInfo.membersText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const idx = line.indexOf(":");
        if (idx === -1) return { familyName: line, members: [] as string[] };
        return {
          familyName: line.slice(0, idx).trim(),
          members: line
            .slice(idx + 1)
            .split(",")
            .map((m) => m.trim())
            .filter(Boolean),
        };
      });
  }, [familieloebInfo]);

  const workshopSlotsOverview = useMemo(() => {
    const slots = ["workshop1", "workshop2", "workshop3", "workshop4", "voksen"] as const;
    const result: {
      slotKey: (typeof slots)[number];
      slotLabel: string;
      workshops: { workshopName: string; participants: string[] }[];
    }[] = [];

    for (const slot of slots) {
      const grouped = new Map<string, string[]>();
      for (const member of members) {
        const workshopName = member[slot];
        if (workshopName) {
          const list = grouped.get(workshopName) || [];
          const label =
            slot === "voksen" ? member.navn : participantDisplayName(member, slot);
          list.push(label);
          grouped.set(workshopName, list);
        }
      }
      const workshops = Array.from(grouped.entries())
        .map(([workshopName, participants]) => ({
          workshopName,
          participants: [...participants].sort((a, b) => a.localeCompare(b, "da")),
        }))
        .sort((a, b) => a.workshopName.localeCompare(b.workshopName, "da"));
      if (workshops.length > 0) {
        result.push({
          slotKey: slot,
          slotLabel: WORKSHOP_LABELS[slot],
          workshops,
        });
      }
    }
    return result;
  }, [members]);

  const aftengruppeSlotsOverview = useMemo(() => {
    const grouped = new Map<string, string[]>();
    for (const member of members) {
      if (member.aftengrupper) {
        const list = grouped.get(member.aftengrupper) || [];
        list.push(member.navn);
        grouped.set(member.aftengrupper, list);
      }
    }
    return Array.from(grouped.entries())
      .map(([gruppeName, participants]) => ({
        workshopName: gruppeName,
        participants: [...participants].sort((a, b) => a.localeCompare(b, "da")),
      }))
      .sort((a, b) => a.workshopName.localeCompare(b.workshopName, "da"));
  }, [members]);

  const myWorkshopsBySlot = useMemo(() => {
    const grouped = new Map<string, AdminAssignedWorkshop[]>();
    for (const item of myWorkshops) {
      const list = grouped.get(item.slot) || [];
      list.push(item);
      grouped.set(item.slot, list);
    }
    return grouped;
  }, [myWorkshops]);

  function formatRoleLabel(roles: AdminAssignedWorkshop["roles"]): string {
    if (roles.includes("alle")) return "Alle (fælles workshop)";
    return roles.map((role) => (role === "underviser" ? "Underviser" : "Hjælper")).join(" · ");
  }

  return (
    <main className="min-h-screen p-6 md:p-10">
      <div className="mx-auto max-w-6xl">
        <header className="mb-8">
          <h1 className="text-2xl font-bold text-slate-800">Dine workshops</h1>
          <p className="mt-1 text-slate-600">
            {isKursusleder
              ? adminNavn
                ? `Workshops hvor ${adminNavn} er underviser eller hjælper.`
                : "Tilføj dit navn under «Navne» i Brugere-tabellen for at se dine workshops."
              : familyLabel
                ? `Workshop-tilmeldinger for ${familyLabel}.`
                : "Her ser du familiens workshop-tilmeldinger."}
          </p>
        </header>

        {isKursusleder ? (
          <>
            {error && (
              <div className="mb-6 rounded-lg bg-red-50 p-4 text-red-700">
                <p className="font-medium">Fejl</p>
                <p className="mt-1 text-sm">{error}</p>
              </div>
            )}

            {myWorkshopsLoading && (
              <p className="text-slate-500">Henter dine workshops...</p>
            )}

            {!myWorkshopsLoading && !adminNavn && (
              <p className="text-slate-500">
                Der er ikke sat et navn på din bruger endnu. Brug Workshopoversigt for at se alle
                workshops.
              </p>
            )}

            {!myWorkshopsLoading && adminNavn && myWorkshops.length === 0 && !error && (
              <p className="text-slate-500">
                Ingen workshops fundet hvor du er med. Tjek at dit navn i Brugere matcher
                Underviser/Hjælpere i Workshopbackend.
              </p>
            )}

            {!myWorkshopsLoading && myWorkshops.length > 0 && (
              <div className="space-y-6">
                {(["workshop1", "workshop2", "workshop3", "workshop4", "voksen"] as const).map(
                  (slot) => {
                    const items = myWorkshopsBySlot.get(slot);
                    if (!items?.length) return null;
                    return (
                      <section key={slot} className="rounded-xl bg-white p-6 shadow-lg">
                        <h2 className="mb-4 text-xl font-semibold text-slate-800">
                          {WORKSHOP_LABELS[slot]}
                        </h2>
                        <div className="space-y-4">
                          {items.map((item) => (
                            <div
                              key={`${slot}-${item.workshopName}`}
                              className="rounded-lg border border-slate-100 bg-slate-50/50 p-4"
                            >
                              <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                                <h3 className="font-semibold text-slate-800">{item.workshopName}</h3>
                                <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">
                                  {formatRoleLabel(item.roles)}
                                </span>
                              </div>
                              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                                <div>
                                  <dt className="text-slate-500">Underviser</dt>
                                  <dd className="text-slate-800">{item.underviser || "—"}</dd>
                                </div>
                                <div>
                                  <dt className="text-slate-500">Hjælpere</dt>
                                  <dd className="text-slate-800">{item.hjaelpere || "—"}</dd>
                                </div>
                                <div>
                                  <dt className="text-slate-500">Lokale</dt>
                                  <dd className="text-slate-800">{item.lokale || "—"}</dd>
                                </div>
                                <div>
                                  <dt className="text-slate-500">Tilmeldte</dt>
                                  <dd className="text-slate-800">{item.count}</dd>
                                </div>
                              </dl>
                            </div>
                          ))}
                        </div>
                      </section>
                    );
                  }
                )}
              </div>
            )}
          </>
        ) : (
          <>
        {error && (
          <div className="mb-6 rounded-lg bg-red-50 p-4 text-red-700">
            <p className="font-medium">Fejl</p>
            <p className="mt-1 text-sm">{error}</p>
          </div>
        )}

        {loadingMembers && (
          <div className="flex items-center gap-2 text-slate-500">
            <svg
              className="h-5 w-5 animate-spin"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
              />
            </svg>
            Henter familiemedlemmer...
          </div>
        )}

        {!loadingMembers && familyLabel && members.length > 0 && (
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-xl bg-white p-6 shadow-lg">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-semibold text-slate-800">Familiemedlemmer</h2>
                {familyLogin && (
                  <div className="flex flex-wrap gap-2">
                    {workshopEditsAllowed && (
                      <Link
                        href="/workshop-tilmelding?rediger=1"
                        className="rounded-lg border border-sky-400 bg-sky-50 px-3 py-2 text-sm font-medium text-sky-900 hover:bg-sky-100"
                      >
                        Ret workshopvalg
                      </Link>
                    )}
                    <Link
                      href="/workshop-tilmelding?tilfoej=1"
                      className="rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100"
                    >
                      Tilføj familiemedlemmer
                    </Link>
                  </div>
                )}
              </div>
              {rettelserLukket && (
                <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                  Det er ikke muligt at rette workshopvalg lige nu — kursuslederen har lukket for
                  rettelser.
                </p>
              )}
              <div className="space-y-4">
                {members.map((member) => (
                  <div
                    key={member.navn}
                    className="rounded-lg border border-slate-100 bg-slate-50/50 p-4"
                  >
                    <h3 className="mb-3 font-semibold text-slate-800">{member.navn}</h3>
                    <dl className="space-y-2">
                      {(["workshop1", "workshop2", "workshop3", "workshop4", "voksen"] as const).map(
                        (key) => {
                          const value = member[key];
                          if (!value) return null;
                          const escort =
                            key !== "voksen" ? member[LEDSAGER_BY_WORKSHOP_SLOT[key]]?.trim() : null;
                          return (
                            <div key={key} className="flex gap-2 text-sm">
                              <dt className="w-28 shrink-0 text-slate-500">
                                {WORKSHOP_LABELS[key]}:
                              </dt>
                              <dd className="text-slate-800">
                                {value}
                                {escort && (
                                  <span className="mt-0.5 block text-xs text-slate-500">{escort}</span>
                                )}
                              </dd>
                            </div>
                          );
                        }
                      )}
                      {member.aftengrupper && (
                        <div className="flex gap-2 text-sm">
                          <dt className="w-28 shrink-0 text-slate-500">Aftengruppe:</dt>
                          <dd className="text-slate-800">{member.aftengrupper}</dd>
                        </div>
                      )}
                      {member.bornegrupper && (
                        <div className="flex gap-2 text-sm">
                          <dt className="w-28 shrink-0 text-slate-500">Børnegruppe:</dt>
                          <dd className="text-slate-800">{member.bornegrupper}</dd>
                        </div>
                      )}
                    </dl>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-xl bg-white p-6 shadow-lg">
              <h2 className="mb-6 text-xl font-semibold text-slate-800">
                Workshops – hvem er på hvad
              </h2>
              <div className="space-y-4">
                {workshopSlotsOverview.length === 0 &&
                aftengruppeSlotsOverview.length === 0 &&
                bornegruppeOverview.length === 0 ? (
                  <p className="text-slate-500">Ingen workshops tilmeldt.</p>
                ) : (
                  <>
                    {workshopSlotsOverview.map(({ slotKey, slotLabel, workshops }) => (
                      <div
                        key={slotKey}
                        className="rounded-lg border border-slate-100 bg-slate-50/50 p-4"
                      >
                        <h3 className="mb-3 text-xs font-medium uppercase tracking-wide text-slate-500">
                          {slotLabel}
                        </h3>
                        <div className="space-y-4">
                          {workshops.map(({ workshopName, participants }) => (
                            <div key={workshopName}>
                              <h4 className="mb-2 font-semibold text-slate-800">{workshopName}</h4>
                              <ul className="space-y-1 text-sm text-slate-600">
                                {participants.map((p) => (
                                  <li key={p}>• {p}</li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                    {aftengruppeSlotsOverview.length > 0 && (
                      <div className="rounded-lg border border-slate-100 bg-slate-50/50 p-4">
                        <h3 className="mb-3 text-xs font-medium uppercase tracking-wide text-slate-500">
                          Aftengruppe
                        </h3>
                        <div className="space-y-4">
                          {aftengruppeSlotsOverview.map(({ workshopName, participants }) => (
                            <div key={workshopName}>
                              <h4 className="mb-2 font-semibold text-slate-800">{workshopName}</h4>
                              <ul className="space-y-1 text-sm text-slate-600">
                                {participants.map((p) => (
                                  <li key={p}>• {p}</li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {bornegruppeOverview.length > 0 && (
                      <div className="space-y-4">
                        <h3 className="text-base font-semibold text-slate-800">
                          Aldersopdelte børnegrupper torsdag formiddag
                        </h3>
                        {bornegruppeOverview.map((group) => (
                          <div
                            key={group.gruppeNavn}
                            className="rounded-lg border border-slate-100 bg-slate-50/50 p-4"
                          >
                            <h4 className="mb-2 font-semibold text-slate-800">{group.gruppeNavn}</h4>
                            <ul className="space-y-1 text-sm text-slate-600">
                              {group.familyFirstNames.map((name) => (
                                <li key={`family-${group.gruppeNavn}-${name}`}>{name}</li>
                              ))}
                              {group.otherFirstNames.map((name) => (
                                <li key={`other-${group.gruppeNavn}-${name}`}>{name}</li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </section>
          </div>
        )}

        {!loadingMembers && !isKursusleder && selectedFamily && members.length === 0 && !error && (
          <div className="rounded-xl bg-white p-6 shadow-lg">
            <p className="text-slate-600">Ingen familiemedlemmer fundet.</p>
            {familyLogin && (
              <Link
                href="/workshop-tilmelding?tilfoej=1"
                className="mt-4 inline-block rounded-lg bg-amber-500 px-4 py-3 text-sm font-medium text-white hover:bg-amber-600"
              >
                Tilføj familiemedlemmer
              </Link>
            )}
          </div>
        )}

        {!isKursusleder && (
          <section className="mt-8 rounded-xl bg-white p-6 shadow-lg">
            <h2 className="mb-3 text-xl font-semibold text-slate-800">Familieløbet</h2>
            {familieloebLoading ? (
              <p className="text-slate-500">Finder jeres hold...</p>
            ) : familieloebInfo ? (
              <div className="space-y-4">
                <p className="font-medium text-slate-700">{familieloebInfo.message}</p>
                <div className="space-y-4 text-sm text-slate-700">
                  {familieloebFamiliesForDisplay.map((family) => (
                    <div key={family.familyName}>
                      <p className="font-semibold text-slate-800">{family.familyName}</p>
                      <ul className="mt-1 space-y-1">
                        {family.members.map((m) => (
                          <li key={`${family.familyName}-${m}`}>• {m}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-slate-500">Holdfordeling er ikke klar endnu.</p>
            )}
          </section>
        )}
          </>
        )}
      </div>
    </main>
  );
}
