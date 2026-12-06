import { UGEPROGRAM, appendVoksencafeProgram } from "@/data/program";
import { normalizeMoedOsStoredImage, toAbsoluteMoedOsImageUrl } from "@/lib/blob-config";
import {
  countFkRecordsByTableKey,
  createFkRecord,
  deleteFkRecord,
  fetchFkRecords,
  getFkTableFieldNames,
  updateFkRecord,
} from "@/lib/fk-records";
import { getKursusYear } from "@/lib/kursus-year";
import { getStaticMoedOsNameToSlugMap } from "@/lib/moed-os";
import { getAppSuperAdminBootstrapCode, isAppSuperAdmin } from "@/lib/super-admin";

const AIRTABLE_BASE_ID = "appWYXnvNcnZS3yPu";
// Deltagerliste pr. år (Supabase table_key participants_YYYY). Legacy Airtable-ID kun til migrering.
const TABLE_2026 = "tblbCaeQzsAhNQyF3";
const TABLE_BETALT = "Betalt";
const TABLE_PROGRAM = "Program";
const TABLE_BRUGERE = "Brugere";
const TABLE_WORKSHOPOVERSIGT = "Workshopoversigt";
const TABLE_WORKSHOPBACKEND = "Workshopbackend";
const TABLE_FAMILIELOEB = "Familieløbet";
const TABLE_MOED_OS = "Mød os";
const TABLE_FORHAANDSTTILMELDING = "Forhåndstilmelding";
const ALDERSGRUPPER_TABLE_NAMES = [
  "Aldersgrupper",
  "Børn i aldersgrupper",
  // Legacy – omdøb denne tabel til "Aldersgrupper" i Airtable (ikke aftengrupper-tilmelding)
  "Aftengrupper",
];

const EMAIL_FIELDS = ["Email", "email", "A Email"];
const BRUGERNAVN_FIELDS = ["Brugernavn", "brugernavn", "Login", "login", "Username", "username"];
const BRUGERE_BRUGERNAVN_FIELDS = ["Brugernavn", "brugernavn", "Login", "login"];

// Feltnavne for workshop-kolonner i 2026-tabellen (Deltagerliste)
export const WORKSHOP_FIELDS: Record<string, string[]> = {
  workshop1: ["Workshop 1", "A Workshop 1"],
  workshop2: ["Workshop 2", "A Workshop 2"],
  workshop3: ["Workshop 3", "A Workshop 3"],
  workshop4: ["Workshop 4", "A Workshop 4"],
  voksen: ["Workshop Forældre", "Forældreworkshop", "A Workshop Forældre", "A Forældreworkshop"],
};

export const WORKSHOP_LEDSAGER_FIELDS: Record<string, string[]> = {
  workshop1: ["Workshop 1 ledsager", "A Workshop 1 ledsager", "Ledsager workshop 1"],
  workshop2: ["Workshop 2 ledsager", "A Workshop 2 ledsager", "Ledsager workshop 2"],
  workshop3: ["Workshop 3 ledsager", "A Workshop 3 ledsager", "Ledsager workshop 3"],
  workshop4: ["Workshop 4 ledsager", "A Workshop 4 ledsager", "Ledsager workshop 4"],
};

export interface AirtableRecord {
  id: string;
  fields: Record<string, unknown>;
}

export interface AirtableResponse {
  records: AirtableRecord[];
  offset?: string;
}

async function fetchTableRecords(tableIdOrName: string): Promise<AirtableRecord[]> {
  const records = await fetchFkRecords(tableIdOrName);
  return records.map((record) => ({
    id: record.id,
    fields: record.fields,
  }));
}

async function fetchAllRecords(): Promise<AirtableRecord[]> {
  return fetchTableRecords(getYearTableId(getKursusYear()));
}

function getWorkshopValues(record: AirtableRecord, possibleNames: string[]): string[] {
  for (const name of possibleNames) {
    if (name in record.fields && record.fields[name]) {
      const value = record.fields[name];
      if (typeof value === "string") return value.trim() ? [value.trim()] : [];
      if (Array.isArray(value))
        return value
          .map((v) => (typeof v === "string" ? v.trim() : String(v).trim()))
          .filter(Boolean);
      return [String(value).trim()].filter(Boolean);
    }
  }
  return [];
}

// Feltnavne for Familie og Navn (Betalt kan bruge andre navne)
const FAMILIE_FIELDS = ["Familie", "familie", "Family", "family"];
const NAVN_FIELDS = ["Navn", "navn", "Name", "name"];
const BARN_VOKSEN_FIELDS = ["Barn/voksen", "Barn/Voksen", "barn_voksen"];
const ALDER_FIELD_OPTIONS = ["Alder", "A Alder", "#Alder", "alder", "Age", "age"];
const BORNEGRUPPER_FIELDS = ["Børnegrupper", "A Børnegrupper", "Bornegrupper", "bornegrupper"];
const RECORD_2026_FAMILIELOEB_HOLD_FIELDS = [
  "Familieløb",
  "Familieløb hold",
  "Familieloeb",
  "Familieloeb hold",
];
const FAMILIELOEB_HOLD_FIELDS = ["Holdnavn", "A Holdnavn", "Hold", "A Hold"];
const FAMILIELOEB_MEDLEMMER_FIELDS = ["Medlemmer", "A Medlemmer"];

function getFieldValue(record: AirtableRecord, possibleNames: string[]): string | null {
  for (const name of possibleNames) {
    if (!(name in record.fields)) continue;
    const value = record.fields[name];
    if (value == null || value === "") continue;
    if (typeof value === "string") return value.trim() || null;
    if (typeof value === "number") return String(value);
    if (Array.isArray(value) && value.length > 0)
      return (typeof value[0] === "string" ? value[0] : String(value[0])).trim() || null;
    return String(value).trim() || null;
  }
  return null;
}

export interface WorkshopCount {
  name: string;
  count: number;
  participants?: string[];
}

export interface WorkshopParticipantDetail {
  navn: string;
  alder: string | null;
  type: string | null;
}

export interface WorkshopFamilyGroup {
  email: string;
  familie: string | null;
  members: WorkshopParticipantDetail[];
}

export interface WorkshopBackendInfo {
  underviser: string | null;
  hjaelpere: string | null;
  lokale: string | null;
}

const WORKSHOPBACKEND_NAME_FIELDS = ["Workshop", "workshop", "Navn", "navn"];
const WORKSHOPBACKEND_UNDERVISER_FIELDS = ["Underviser", "underviser"];
const WORKSHOPBACKEND_HJAELPERE_FIELDS = ["Hjælpere", "Hjaelpere", "Helpere"];
const WORKSHOPBACKEND_LOKALE_FIELDS = [
  "Lokale",
  "lokale",
  "Lokation",
  "lokation",
  "Room",
  "room",
];

export function normalizeWorkshopName(name: string): string {
  const normalized = name
    .replace(/[\u2028\u2029]/g, "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s*-\s*/g, " - ")
    .replace(/\s+/g, " ")
    .trim();
  if (normalized === "naturbingo" || normalized === "natur bingo") {
    return "natursafari";
  }
  if (normalized === "vildt!" || /^vildt!\s*(\(snak og .*\))?$/.test(normalized)) {
    return "fra fasan til flammer";
  }
  return normalized;
}

function pickCanonicalWorkshopDisplayName(
  spellings: Map<string, number>,
  fallback: string
): string {
  let best = fallback;
  let bestCount = -1;
  spellings.forEach((count, name) => {
    if (count > bestCount || (count === bestCount && name.localeCompare(best, "da") < 0)) {
      best = name;
      bestCount = count;
    }
  });
  return best;
}

export async function getWorkshopBackendInfo(
  workshopOptionName: string
): Promise<WorkshopBackendInfo | null> {
  try {
    const records = await fetchTableRecords(TABLE_WORKSHOPBACKEND);
    const target = normalizeWorkshopName(workshopOptionName);

    for (const record of records) {
      const parsed = readWorkshopBackendRecord(record);
      if (!parsed || normalizeWorkshopName(parsed.workshopName) !== target) continue;
      return parsed.info;
    }
  } catch {
    // Workshopbackend table might not exist yet
  }
  return null;
}

function getStaffFieldRaw(record: AirtableRecord, possibleNames: string[]): unknown {
  for (const name of possibleNames) {
    if (!(name in record.fields)) continue;
    const value = record.fields[name];
    if (value == null || value === "") continue;
    return value;
  }
  return null;
}

function staffNamesFromFieldValue(value: unknown): string[] {
  if (value == null || value === "") return [];
  if (typeof value === "string") return parseStaffNames(value);
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      if (typeof item === "string") return parseStaffNames(item);
      return [String(item).trim()].filter(Boolean);
    });
  }
  if (typeof value === "number") return [String(value)];
  return parseStaffNames(String(value));
}

function staffFieldDisplayValue(value: unknown): string | null {
  const names = staffNamesFromFieldValue(value);
  return names.length > 0 ? names.join(", ") : null;
}

function staffNamesIncludeAlle(names: string[]): boolean {
  return names.some((name) => normalizePersonName(name) === "alle");
}

function adminMatchesStaffNames(adminNavn: string, names: string[]): boolean {
  return names.some((name) => personNameMatchesStaff(adminNavn, name));
}

function readWorkshopBackendRecord(record: AirtableRecord): {
  workshopName: string;
  info: WorkshopBackendInfo;
  underviserNames: string[];
  hjaelpereNames: string[];
} | null {
  const workshopName = getFieldValue(record, WORKSHOPBACKEND_NAME_FIELDS);
  if (!workshopName) return null;
  const underviserRaw = getStaffFieldRaw(record, WORKSHOPBACKEND_UNDERVISER_FIELDS);
  const hjaelpereRaw = getStaffFieldRaw(record, WORKSHOPBACKEND_HJAELPERE_FIELDS);
  const underviserNames = staffNamesFromFieldValue(underviserRaw);
  const hjaelpereNames = staffNamesFromFieldValue(hjaelpereRaw);
  return {
    workshopName,
    info: {
      underviser: staffFieldDisplayValue(underviserRaw),
      hjaelpere: staffFieldDisplayValue(hjaelpereRaw),
      lokale: getFieldValue(record, WORKSHOPBACKEND_LOKALE_FIELDS),
    },
    underviserNames,
    hjaelpereNames,
  };
}

function normalizePersonName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function parseStaffNames(raw: string | null): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split(/[,;/]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function personNameMatchesStaff(adminNavn: string, staffName: string): boolean {
  const adminNorm = normalizePersonName(adminNavn);
  const staffNorm = normalizePersonName(staffName);
  if (!adminNorm || !staffNorm || staffNorm === "alle") return false;
  if (adminNorm === staffNorm) return true;
  return (
    staffNorm.startsWith(`${adminNorm} `) ||
    staffNorm.startsWith(`${adminNorm}.`) ||
    adminNorm.startsWith(`${staffNorm} `) ||
    adminNorm.startsWith(`${staffNorm}.`)
  );
}

function isAdminAssignedToParsed(
  parsed: {
    underviserNames: string[];
    hjaelpereNames: string[];
  },
  adminNavn: string
): boolean {
  if (
    staffNamesIncludeAlle(parsed.underviserNames) ||
    staffNamesIncludeAlle(parsed.hjaelpereNames)
  ) {
    return true;
  }
  return (
    adminMatchesStaffNames(adminNavn, parsed.underviserNames) ||
    adminMatchesStaffNames(adminNavn, parsed.hjaelpereNames)
  );
}

function getAdminWorkshopRolesFromParsed(
  parsed: {
    info: WorkshopBackendInfo;
    underviserNames: string[];
    hjaelpereNames: string[];
  },
  adminNavn: string
): ("underviser" | "hjaelper" | "alle")[] {
  if (
    staffNamesIncludeAlle(parsed.underviserNames) ||
    staffNamesIncludeAlle(parsed.hjaelpereNames)
  ) {
    return ["alle"];
  }
  const roles: ("underviser" | "hjaelper")[] = [];
  if (adminMatchesStaffNames(adminNavn, parsed.underviserNames)) roles.push("underviser");
  if (adminMatchesStaffNames(adminNavn, parsed.hjaelpereNames)) roles.push("hjaelper");
  return roles;
}

export function getAdminWorkshopRoles(
  backend: WorkshopBackendInfo,
  adminNavn: string
): ("underviser" | "hjaelper" | "alle")[] {
  return getAdminWorkshopRolesFromParsed(
    {
      info: backend,
      underviserNames: parseStaffNames(backend.underviser),
      hjaelpereNames: parseStaffNames(backend.hjaelpere),
    },
    adminNavn
  );
}

export async function getAssignedWorkshopOptionKeys(adminNavn: string): Promise<Set<string>> {
  const assigned = new Set<string>();
  try {
    const records = await fetchTableRecords(TABLE_WORKSHOPBACKEND);
    for (const record of records) {
      const parsed = readWorkshopBackendRecord(record);
      if (!parsed || !isAdminAssignedToParsed(parsed, adminNavn)) continue;
      assigned.add(normalizeWorkshopName(parsed.workshopName));
    }
  } catch {
    // Workshopbackend table might not exist yet
  }
  return assigned;
}

export async function adminCanAccessWorkshopOption(
  workshopOptionName: string,
  bruger: BrugerInfo
): Promise<boolean> {
  if (!bruger.isAdmin) return false;
  if (!bruger.adminNavn?.trim()) return true;
  const assigned = await getAssignedWorkshopOptionKeys(bruger.adminNavn);
  return assigned.has(normalizeWorkshopName(workshopOptionName));
}

export async function filterWorkshopCountsForAdmin<T extends { name: string }>(
  counts: T[],
  bruger: BrugerInfo
): Promise<T[]> {
  if (!bruger.isAdmin || !bruger.adminNavn?.trim()) return counts;
  const assigned = await getAssignedWorkshopOptionKeys(bruger.adminNavn);
  return counts.filter((item) => assigned.has(normalizeWorkshopName(item.name)));
}

const WORKSHOP_SLOT_KEYS = ["workshop1", "workshop2", "workshop3", "workshop4", "voksen"] as const;
export type WorkshopSlotKey = (typeof WORKSHOP_SLOT_KEYS)[number];

export interface AdminAssignedWorkshopItem {
  slot: WorkshopSlotKey;
  workshopName: string;
  count: number;
  roles: ("underviser" | "hjaelper" | "alle")[];
  underviser: string | null;
  hjaelpere: string | null;
  lokale: string | null;
}

export async function getAdminAssignedWorkshops(
  adminNavn: string
): Promise<AdminAssignedWorkshopItem[]> {
  const countByNorm = new Map<string, { slot: WorkshopSlotKey; name: string; count: number }>();
  for (const slot of WORKSHOP_SLOT_KEYS) {
    const counts = await getWorkshopCounts(slot);
    for (const item of counts) {
      countByNorm.set(normalizeWorkshopName(item.name), {
        slot,
        name: item.name,
        count: item.count,
      });
    }
  }

  const slotByNorm = new Map<string, WorkshopSlotKey>();
  try {
    const options = await getWorkshopOptions(getKursusYear());
    for (const slot of WORKSHOP_SLOT_KEYS) {
      for (const name of options[slot] || []) {
        slotByNorm.set(normalizeWorkshopName(name), slot);
      }
    }
  } catch {
    // Workshopoversigt kan mangle
  }

  const results: AdminAssignedWorkshopItem[] = [];

  try {
    const records = await fetchTableRecords(TABLE_WORKSHOPBACKEND);
    for (const record of records) {
      const parsed = readWorkshopBackendRecord(record);
      if (!parsed || !isAdminAssignedToParsed(parsed, adminNavn)) continue;

      const norm = normalizeWorkshopName(parsed.workshopName);
      const registration = countByNorm.get(norm);
      const slot = registration?.slot ?? slotByNorm.get(norm) ?? "workshop1";

      results.push({
        slot,
        workshopName: registration?.name ?? parsed.workshopName,
        count: registration?.count ?? 0,
        roles: getAdminWorkshopRolesFromParsed(parsed, adminNavn),
        underviser: parsed.info.underviser,
        hjaelpere: parsed.info.hjaelpere,
        lokale: parsed.info.lokale,
      });
    }
  } catch {
    // Workshopbackend table might not exist yet
  }

  return results.sort((a, b) => {
    const slotOrder = WORKSHOP_SLOT_KEYS.indexOf(a.slot) - WORKSHOP_SLOT_KEYS.indexOf(b.slot);
    if (slotOrder !== 0) return slotOrder;
    return a.workshopName.localeCompare(b.workshopName, "da");
  });
}

function isVoksenType(type: string | null): boolean {
  return type?.trim().toLowerCase() === "voksen";
}

function formatParticipantAlder(type: string | null, alderRaw: string | null): string | null {
  if (isVoksenType(type) || !alderRaw?.trim()) return null;
  const trimmed = alderRaw.trim();
  return trimmed.endsWith("år") ? trimmed : `${trimmed} år`;
}

export async function getWorkshopParticipantsGrouped(
  workshopKey: keyof typeof WORKSHOP_FIELDS,
  workshopOptionName: string
): Promise<WorkshopFamilyGroup[]> {
  const records = await fetchAllRecords();
  const possibleNames = WORKSHOP_FIELDS[workshopKey];
  const optionNorm = normalizeWorkshopName(workshopOptionName);
  const byEmail = new Map<string, WorkshopFamilyGroup>();

  for (const record of records) {
    const workshopNames = getWorkshopValues(record, possibleNames);
    const matches = workshopNames.some((w) => normalizeWorkshopName(w) === optionNorm);
    if (!matches) continue;

    const email = getEmailFromRecord(record)?.trim().toLowerCase() || "ukendt";
    const navn = getFieldValue(record, NAVN_FIELDS) || "Ukendt";
    const type = getFieldValue(record, BARN_VOKSEN_FIELDS);
    const alder = formatParticipantAlder(type, getFieldValue(record, ALDER_FIELD_OPTIONS));
    const familie = getFieldValue(record, FAMILIE_FIELDS);

    let group = byEmail.get(email);
    if (!group) {
      group = { email, familie, members: [] };
      byEmail.set(email, group);
    }
    if (familie && !group.familie) group.familie = familie;

    group.members.push({ navn, alder, type });
  }

  return Array.from(byEmail.values())
    .sort((a, b) => {
      const labelA = (a.familie || a.email).toLocaleLowerCase("da");
      const labelB = (b.familie || b.email).toLocaleLowerCase("da");
      return labelA.localeCompare(labelB, "da");
    })
    .map((group) => ({
      ...group,
      members: group.members.sort((a, b) => a.navn.localeCompare(b.navn, "da")),
    }));
}

export async function getAftengruppeParticipantsGrouped(
  aftengruppeName: string
): Promise<WorkshopFamilyGroup[]> {
  const records = await fetchTableRecords(getYearTableId(getCurrentYear()));
  const optionNorm = aftengruppeName.trim().toLowerCase();
  const byEmail = new Map<string, WorkshopFamilyGroup>();

  for (const record of records) {
    const selected = getFieldValue(record, ACTIVITY_FIELD_OPTIONS.aftengrupper);
    if (!selected || selected.trim().toLowerCase() !== optionNorm) continue;

    const email = getEmailFromRecord(record)?.trim().toLowerCase() || "ukendt";
    const navn = getFieldValue(record, NAVN_FIELDS) || "Ukendt";
    const type = getFieldValue(record, BARN_VOKSEN_FIELDS);
    const alder = formatParticipantAlder(type, getFieldValue(record, ALDER_FIELD_OPTIONS));
    const familie = getFieldValue(record, FAMILIE_FIELDS);

    let group = byEmail.get(email);
    if (!group) {
      group = { email, familie, members: [] };
      byEmail.set(email, group);
    }
    if (familie && !group.familie) group.familie = familie;

    group.members.push({ navn, alder, type });
  }

  return Array.from(byEmail.values())
    .sort((a, b) => {
      const labelA = (a.familie || a.email).toLocaleLowerCase("da");
      const labelB = (b.familie || b.email).toLocaleLowerCase("da");
      return labelA.localeCompare(labelB, "da");
    })
    .map((group) => ({
      ...group,
      members: group.members.sort((a, b) => a.navn.localeCompare(b.navn, "da")),
    }));
}

function isActivityRegistered(value: string | null): boolean {
  return Boolean(value?.trim());
}

export async function getActivityCount(fieldKey: ActivityFieldKey): Promise<number> {
  const records = await fetchTableRecords(getYearTableId(getCurrentYear()));
  let count = 0;
  for (const record of records) {
    const val = getFieldValue(record, ACTIVITY_FIELD_OPTIONS[fieldKey]);
    if (isActivityRegistered(val)) count += 1;
  }
  return count;
}

export async function getActivityParticipantsGrouped(
  fieldKey: ActivityFieldKey
): Promise<WorkshopFamilyGroup[]> {
  const records = await fetchTableRecords(getYearTableId(getCurrentYear()));
  const byEmail = new Map<string, WorkshopFamilyGroup>();

  for (const record of records) {
    const val = getFieldValue(record, ACTIVITY_FIELD_OPTIONS[fieldKey]);
    if (!isActivityRegistered(val)) continue;

    const email = getEmailFromRecord(record)?.trim().toLowerCase() || "ukendt";
    const navn = getFieldValue(record, NAVN_FIELDS) || "Ukendt";
    const type = getFieldValue(record, BARN_VOKSEN_FIELDS);
    const alder = formatParticipantAlder(type, getFieldValue(record, ALDER_FIELD_OPTIONS));
    const familie = getFieldValue(record, FAMILIE_FIELDS);

    let group = byEmail.get(email);
    if (!group) {
      group = { email, familie, members: [] };
      byEmail.set(email, group);
    }
    if (familie && !group.familie) group.familie = familie;

    group.members.push({ navn, alder, type });
  }

  return Array.from(byEmail.values())
    .sort((a, b) => {
      const labelA = (a.familie || a.email).toLocaleLowerCase("da");
      const labelB = (b.familie || b.email).toLocaleLowerCase("da");
      return labelA.localeCompare(labelB, "da");
    })
    .map((group) => ({
      ...group,
      members: group.members.sort((a, b) => a.navn.localeCompare(b.navn, "da")),
    }));
}

export async function getWorkshopCounts(
  workshopKey: keyof typeof WORKSHOP_FIELDS,
  withParticipants = false
): Promise<WorkshopCount[]> {
  const records = await fetchAllRecords();
  const possibleNames = WORKSHOP_FIELDS[workshopKey];
  const counts = new Map<
    string,
    { count: number; participants: string[]; spellings: Map<string, number> }
  >();

  for (const record of records) {
    const workshopNames = getWorkshopValues(record, possibleNames);
    const participantName = getFieldValue(record, NAVN_FIELDS) || "Ukendt";
    for (const name of workshopNames) {
      const trimmed = name.trim();
      if (!trimmed) continue;
      const norm = normalizeWorkshopName(trimmed);
      if (!norm) continue;

      const existing = counts.get(norm) || {
        count: 0,
        participants: [],
        spellings: new Map<string, number>(),
      };
      existing.count += 1;
      existing.participants.push(participantName);
      existing.spellings.set(trimmed, (existing.spellings.get(trimmed) || 0) + 1);
      counts.set(norm, existing);
    }
  }

  return Array.from(counts.values())
    .map(({ count, participants, spellings }) => ({
      name: pickCanonicalWorkshopDisplayName(spellings, "Ukendt"),
      count,
      ...(withParticipants && { participants }),
    }))
    .sort((a, b) => b.count - a.count);
}

export async function getFamilies(): Promise<string[]> {
  const records = await fetchAllRecords();
  const families = new Set<string>();
  for (const record of records) {
    const fam = getFieldValue(record, FAMILIE_FIELDS);
    if (fam) families.add(fam);
  }
  return Array.from(families).sort((a, b) => a.localeCompare(b));
}

export async function getEmailsFrom2026(): Promise<string[]> {
  const records = await fetchAllRecords();
  const emails = new Set<string>();
  for (const record of records) {
    const em = getEmailFromRecord(record);
    if (em?.trim()) emails.add(em.trim().toLowerCase());
  }
  return Array.from(emails).sort((a, b) => a.localeCompare(b));
}

function getEmailFromRecord(record: AirtableRecord): string | null {
  return getFieldValue(record, EMAIL_FIELDS);
}

export function normalizeLoginName(login: string): string {
  return login.trim().replace(/\s+/g, " ");
}

function getParticipantLoginFromRecord(record: AirtableRecord): string | null {
  return (
    getFieldValue(record, BRUGERNAVN_FIELDS) || getFieldValue(record, FAMILIE_FIELDS)
  );
}

function loginMatchesRecord(record: AirtableRecord, login: string): boolean {
  const target = normalizeLoginName(login).toLowerCase();
  const candidates = [
    getFieldValue(record, BRUGERNAVN_FIELDS),
    getFieldValue(record, FAMILIE_FIELDS),
  ];
  return candidates.some((c) => c && normalizeLoginName(c).toLowerCase() === target);
}

export function normalizeMemberName(navn: string): string {
  return navn.trim().toLowerCase();
}

export async function listParticipantRecordIdsForName(
  login: string,
  navn: string
): Promise<string[]> {
  const target = normalizeMemberName(navn);
  if (!target) return [];
  const ids: string[] = [];
  const records = await fetchAllRecords();
  for (const record of records) {
    if (!loginMatchesRecord(record, login)) continue;
    const n = getFieldValue(record, NAVN_FIELDS);
    if (n && normalizeMemberName(n) === target) ids.push(record.id);
  }
  return ids;
}

export async function getFamilyByEmail(email: string): Promise<string | null> {
  return getFamilyByLogin(email);
}

export async function getFamilyByLogin(login: string): Promise<string | null> {
  const records = await fetchAllRecords();
  for (const record of records) {
    if (!loginMatchesRecord(record, login)) continue;
    const fam = getFieldValue(record, FAMILIE_FIELDS);
    return fam || getParticipantLoginFromRecord(record) || null;
  }
  return null;
}

export async function emailExistsIn2026(email: string): Promise<boolean> {
  return loginExistsInYearTable(email);
}

export async function loginExistsInYearTable(login: string): Promise<boolean> {
  const records = await fetchAllRecords();
  for (const record of records) {
    if (loginMatchesRecord(record, login)) return true;
  }
  return false;
}

export async function hasAnyParticipantsInKursusYear(): Promise<boolean> {
  const records = await fetchTableRecords(getYearTableId(getKursusYear()));
  return records.some((rec) => Object.keys(rec.fields).length > 0);
}

export function getYearTableId(year: number): string {
  return String(year);
}

function getActiveYearTableId(): string {
  return getYearTableId(getKursusYear());
}

function fieldHasText(value: unknown): boolean {
  if (value == null) return false;
  return String(value).trim().length > 0;
}

export async function hasFamilyRoster(login: string, year: number): Promise<boolean> {
  const tableId = getYearTableId(year);
  const records = await fetchTableRecords(tableId);
  for (const record of records) {
    if (!loginMatchesRecord(record, login)) continue;
    const navn = getFieldValue(record, NAVN_FIELDS);
    const alder = getFieldValue(record, ALDER_FIELD_OPTIONS);
    if (navn?.trim() && fieldHasText(alder)) return true;
  }
  return false;
}

export async function hasWorkshopRegistration(login: string, year: number): Promise<boolean> {
  if (!(await hasFamilyRoster(login, year))) return false;
  const normalized = normalizeLoginName(login);
  const members = await getFamilyMembersByLogin(normalized);
  if (members.length === 0) return false;
  return members.every(
    (m) =>
      Boolean(m.workshop1?.trim()) &&
      Boolean(m.workshop2?.trim()) &&
      Boolean(m.workshop3?.trim()) &&
      Boolean(m.workshop4?.trim())
  );
}

const WORKSHOPS_TILMELDT_FIELDS = ["WorkshopTilmeldt", "Workshops tilmeldt", "workshops_tilmeldt"];

function parseWorkshopsTilmeldtFlag(raw: string | null | undefined): boolean {
  if (!raw?.trim()) return false;
  const s = raw.trim().toLowerCase();
  return s === "ja" || s === "true" || s === "1" || s === "x" || s === "yes";
}

/** Bruger har gennemført workshop-flow (database + evt. flag på Brugere). */
export async function hasCompletedWorkshopRegistration(
  login: string,
  year: number
): Promise<boolean> {
  const bruger = await getBrugerByLogin(login);
  if (bruger?.workshopsTilmeldt) return true;
  const complete = await hasWorkshopRegistration(login, year);
  if (complete) {
    void markBrugerWorkshopsTilmeldt(login).catch(() => undefined);
  }
  return complete;
}

export async function markBrugerWorkshopsTilmeldt(login: string): Promise<void> {
  const bruger = await getBrugerByLogin(login);
  if (!bruger?.recordId) return;
  await updateAirtableRecord(TABLE_BRUGERE, bruger.recordId, {
    WorkshopTilmeldt: "Ja",
  });
}

export async function getParticipantRecordIdsByLogin(
  login: string
): Promise<Map<string, string>> {
  const records = await fetchAllRecords();
  const map = new Map<string, string>();
  for (const record of records) {
    if (!loginMatchesRecord(record, login)) continue;
    const navn = getFieldValue(record, NAVN_FIELDS);
    if (!navn?.trim()) continue;
    map.set(navn.trim().toLowerCase(), record.id);
  }
  return map;
}

export async function getParticipantRecordId(login: string, navn: string): Promise<string | null> {
  const map = await getParticipantRecordIdsByLogin(login);
  return map.get(navn.trim().toLowerCase()) ?? null;
}

const KODE_FIELDS = ["A Kode", "Kode", "kode", "Code", "code"];
const BRUGERSTATUS_FIELDS = ["Brugerstatus", "A Brugerstatus", "brugerstatus"];
const BRUGERE_NAVN_FIELDS = ["Navne", "Navn", "navn", "Name", "name"];

export interface BrugerInfo {
  recordId: string;
  code: string | null;
  isAdmin: boolean;
  adminNavn: string | null;
  workshopsTilmeldt: boolean;
}

function isAdminBrugerstatus(raw: string | null): boolean {
  const value = raw?.trim().toLowerCase();
  return value === "admin" || value === "kursusleder";
}

function resolveBrugerIsAdmin(login: string, brugerstatus: string | null): boolean {
  if (isAppSuperAdmin(login)) return true;
  return isAdminBrugerstatus(brugerstatus);
}

/** Sikrer super-admin-række i Brugere (Admin + kode). */
export async function upsertAppSuperAdminBruger(login: string, code: string): Promise<void> {
  const normalized = normalizeLoginName(login);
  if (!isAppSuperAdmin(normalized)) return;

  const kode = code.trim();
  if (kode.length < 4) {
    throw new Error("Super-admin kode skal være mindst 4 tegn");
  }

  const existing = await getBrugerByLogin(normalized);
  const fields: Record<string, unknown> = {
    Brugernavn: normalized,
    Brugerstatus: "Admin",
    Kode: kode,
    Navne: existing?.adminNavn?.trim() || "Nikolaj",
  };

  if (existing?.recordId) {
    await updateAirtableRecord(TABLE_BRUGERE, existing.recordId, fields);
  } else {
    await createAirtableRecord(TABLE_BRUGERE, fields);
  }
}

export async function getBrugerByEmail(email: string): Promise<BrugerInfo | null> {
  return getBrugerByLogin(email);
}

export async function getBrugerByLogin(login: string): Promise<BrugerInfo | null> {
  const normalized = normalizeLoginName(login);
  const target = normalized.toLowerCase();
  try {
    const records = await fetchTableRecords(TABLE_BRUGERE);
    let fallback: BrugerInfo | null = null;
    for (const record of records) {
      const brugerLogin = getFieldValue(record, BRUGERE_BRUGERNAVN_FIELDS);
      if (brugerLogin?.toLowerCase() !== target) continue;
      const code = getFieldValue(record, KODE_FIELDS)?.trim() || null;
      const status = getFieldValue(record, BRUGERSTATUS_FIELDS);
      const isAdmin = resolveBrugerIsAdmin(normalized, status);
      const adminNavn = getFieldValue(record, BRUGERE_NAVN_FIELDS)?.trim() || null;
      const workshopsTilmeldt = parseWorkshopsTilmeldtFlag(
        getFieldValue(record, WORKSHOPS_TILMELDT_FIELDS)
      );
      const info: BrugerInfo = { recordId: record.id, code, isAdmin, adminNavn, workshopsTilmeldt };
      if (code) return info;
      fallback = info;
    }
    if (fallback) {
      return {
        ...fallback,
        isAdmin: resolveBrugerIsAdmin(normalized, null) || fallback.isAdmin,
      };
    }
    if (isAppSuperAdmin(normalized)) {
      return {
        recordId: "",
        code: null,
        isAdmin: true,
        adminNavn: "Nikolaj",
        workshopsTilmeldt: false,
      };
    }
    return null;
  } catch {
    // Brugere table might not exist
  }
  if (isAppSuperAdmin(normalized)) {
    return {
      recordId: "",
      code: null,
      isAdmin: true,
      adminNavn: "Nikolaj",
      workshopsTilmeldt: false,
    };
  }
  return null;
}

export async function getBrugerCode(email: string): Promise<string | null> {
  const bruger = await getBrugerByEmail(email);
  return bruger?.code ?? null;
}

export async function brugerExistsInBrugere(email: string): Promise<boolean> {
  const recordId = await getBrugerRecordId(email);
  return recordId !== null;
}

export async function createAirtableRecord(
  tableIdOrName: string,
  fields: Record<string, unknown>
): Promise<{ id: string }> {
  return createFkRecord(tableIdOrName, fields);
}

export async function updateAirtableRecord(
  tableIdOrName: string,
  recordId: string,
  fields: Record<string, unknown>
): Promise<void> {
  await updateFkRecord(tableIdOrName, recordId, fields);
}

export async function deleteAirtableRecord(
  tableIdOrName: string,
  recordId: string
): Promise<void> {
  await deleteFkRecord(tableIdOrName, recordId);
}

/** Kode «Slet» ved login — afmelder familien helt. */
export const FAMILY_SELF_DELETE_CODE = "slet";

export function isFamilySelfDeleteCode(raw: string): boolean {
  return normalizeLoginName(raw).toLowerCase() === FAMILY_SELF_DELETE_CODE;
}

/** Slet alle deltagere (frigør workshops) + bruger-login for familielogin. */
export async function deleteFamilyByLogin(login: string): Promise<{
  deletedParticipantRows: number;
  deletedBrugerRows: number;
}> {
  const normalized = normalizeLoginName(login);
  let deletedParticipantRows = 0;
  let deletedBrugerRows = 0;

  const yearTable = getYearTableId(getKursusYear());
  const participants = await fetchTableRecords(yearTable);
  for (const record of participants) {
    if (!loginMatchesRecord(record, normalized)) continue;
    await deleteAirtableRecord(yearTable, record.id);
    deletedParticipantRows += 1;
  }

  try {
    const brugere = await fetchTableRecords(TABLE_BRUGERE);
    for (const record of brugere) {
      const brugerLogin = getFieldValue(record, BRUGERE_BRUGERNAVN_FIELDS);
      if (!brugerLogin || normalizeLoginName(brugerLogin).toLowerCase() !== normalized.toLowerCase()) {
        continue;
      }
      await deleteAirtableRecord(TABLE_BRUGERE, record.id);
      deletedBrugerRows += 1;
    }
  } catch {
    // Brugere-tabellen kan mangle
  }

  return { deletedParticipantRows, deletedBrugerRows };
}

export async function getBrugerRecordId(email: string): Promise<string | null> {
  const bruger = await getBrugerByEmail(email);
  return bruger?.recordId ?? null;
}

// Workshopoversigt: hver workshop har sin egen kolonne med række 1-6
const WORKSHOPOVERSIGT_OPTION_FIELDS: Record<string, string[]> = {
  workshop1: ["A Workshop 1", "Workshop 1"],
  workshop2: ["A Workshop 2", "Workshop 2"],
  workshop3: ["A Workshop 3", "Workshop 3"],
  workshop4: ["A Workshop 4", "Workshop 4"],
  voksen: ["Forældreworkshop", "A Forældreworkshop", "A Workshop Forældre", "Workshop Forældre"],
  aftengrupper: ["A Aftengrupper", "Aftengrupper", "Aftengrupper tilmelding"],
};

export async function getWorkshopOptions(year: number): Promise<Record<string, string[]>> {
  const result: Record<string, string[]> = {
    workshop1: [],
    workshop2: [],
    workshop3: [],
    workshop4: [],
    voksen: [],
  };

  // Hent valgmuligheder fra Workshopoversigt – hver kolonne har sine egne options
  try {
    const woRecords = await fetchTableRecords(TABLE_WORKSHOPOVERSIGT);
    for (const key of Object.keys(WORKSHOPOVERSIGT_OPTION_FIELDS) as (keyof typeof WORKSHOPOVERSIGT_OPTION_FIELDS)[]) {
      const names = WORKSHOPOVERSIGT_OPTION_FIELDS[key];
      const byNorm = new Map<string, string>();
      for (const rec of woRecords) {
        const vals = getWorkshopValues(rec, names);
        for (const v of vals) {
          const trimmed = v.trim();
          if (!trimmed) continue;
          const norm = normalizeWorkshopName(trimmed);
          const prev = byNorm.get(norm);
          if (!prev || trimmed.localeCompare(prev, "da") < 0) {
            byNorm.set(norm, trimmed);
          }
        }
      }
      result[key] = Array.from(byNorm.values()).sort((a, b) => a.localeCompare(b, "da"));
    }
  } catch {
    // Workshopoversigt kan mangle
  }

  return result;
}

function getWorkshopSlotLokation(
  rec: AirtableRecord,
  slotKey: keyof typeof WORKSHOPOVERSIGT_OPTION_FIELDS
): string | null {
  return (
    getFieldValue(rec, WORKSHOPOVERSIGT_LOKATION_FIELDS[slotKey] || []) ||
    getFieldValue(rec, WORKSHOPOVERSIGT_GENERIC_LOKATION_FIELDS)
  );
}

export async function getWorkshopLocationByName(): Promise<Record<string, string>> {
  const locations = new Map<string, string>();
  const slotLocations = new Map<string, string>();

  try {
    const records = await fetchTableRecords(TABLE_WORKSHOPOVERSIGT);
    const slotKeys = Object.keys(WORKSHOPOVERSIGT_OPTION_FIELDS) as (keyof typeof WORKSHOPOVERSIGT_OPTION_FIELDS)[];

    for (const rec of records) {
      for (const key of slotKeys) {
        const lokation = getWorkshopSlotLokation(rec, key);
        if (lokation?.trim() && !slotLocations.has(key)) {
          slotLocations.set(key, lokation.trim());
        }
      }
    }

    for (const rec of records) {
      for (const key of slotKeys) {
        const names = getWorkshopValues(rec, WORKSHOPOVERSIGT_OPTION_FIELDS[key]);
        if (names.length === 0) continue;

        const lokation = getWorkshopSlotLokation(rec, key) || slotLocations.get(key);
        if (!lokation?.trim()) continue;

        for (const name of names) {
          const trimmed = name.trim();
          if (!trimmed) continue;
          locations.set(normalizeWorkshopName(trimmed), lokation.trim());
        }
      }
    }
  } catch {
    // Workshopoversigt kan mangle
  }

  try {
    const records = await fetchTableRecords(TABLE_WORKSHOPBACKEND);
    for (const record of records) {
      const parsed = readWorkshopBackendRecord(record);
      if (!parsed) continue;
      const lokation = parsed.info.lokale?.trim();
      if (!lokation) continue;
      const key = normalizeWorkshopName(parsed.workshopName);
      if (!locations.has(key)) {
        locations.set(key, lokation);
      }
    }
  } catch {
    // Workshopbackend kan mangle
  }

  return Object.fromEntries(locations);
}

// Årstabel: feltnavne – debug viser Aftengrupper (uden A), prøv Gyserløb/Sheltertur uden A
const ACTIVITY_FIELD_OPTIONS: Record<string, string[]> = {
  aftengrupper: ["Aftengrupper", "A Aftengrupper"],
  gyserløb: ["Gyserløb", "A Gyserløb"],
  sheltertur: ["Sheltertur", "A Sheltertur"],
  sheltertur_med_overnatning: ["Sheltertur med overnatning", "A Sheltertur med overnatning"],
};

export type ActivityFieldKey =
  | "aftengrupper"
  | "gyserløb"
  | "sheltertur"
  | "sheltertur_med_overnatning";

const SHELTERTUR_FIELD_KEYS: ActivityFieldKey[] = ["sheltertur", "sheltertur_med_overnatning"];
const WORKSHOPOVERSIGT_MAX_FIELDS = ["# Max", "Max", "A Max"];
const WORKSHOPOVERSIGT_LOKATION_FIELDS: Record<string, string[]> = {
  workshop1: [
    "Workshop 1 lokation",
    "A Workshop 1 lokation",
    "Lokation Workshop 1",
    "A Lokation Workshop 1",
    "Lokation 1",
    "A Lokation 1",
  ],
  workshop2: [
    "Workshop 2 lokation",
    "A Workshop 2 lokation",
    "Lokation Workshop 2",
    "A Lokation Workshop 2",
    "Lokation 2",
    "A Lokation 2",
  ],
  workshop3: [
    "Workshop 3 lokation",
    "A Workshop 3 lokation",
    "Lokation Workshop 3",
    "A Lokation Workshop 3",
    "Lokation 3",
    "A Lokation 3",
  ],
  workshop4: [
    "Workshop 4 lokation",
    "A Workshop 4 lokation",
    "Lokation Workshop 4",
    "A Lokation Workshop 4",
    "Lokation 4",
    "A Lokation 4",
  ],
  voksen: [
    "Forældreworkshop lokation",
    "A Forældreworkshop lokation",
    "Lokation Forældreworkshop",
    "A Lokation Forældreworkshop",
    "Lokation Workshop Forældre",
    "A Lokation Workshop Forældre",
    "Lokation forældre",
  ],
  aftengrupper: [
    "Aftengrupper lokation",
    "A Aftengrupper lokation",
    "Lokation Aftengrupper",
    "A Lokation Aftengrupper",
  ],
};
const WORKSHOPOVERSIGT_GENERIC_LOKATION_FIELDS = ["Lokation", "A Lokation", "lokation"];

function resolveFieldName(allFieldNames: Set<string>, possibleNames: string[]): string {
  for (const name of possibleNames) {
    if (allFieldNames.has(name)) return name;
  }
  return possibleNames[0];
}

/** Løser faktiske feltnavne i årets deltager-tabel (Supabase/Airtable). */
export async function getParticipantFieldResolvers(tableId: string) {
  const fieldNames = await getTableFieldNames(tableId);
  const workshop: Record<string, string> = {};
  for (const [slot, opts] of Object.entries(WORKSHOP_FIELDS)) {
    workshop[slot] = resolveFieldName(fieldNames, opts);
  }
  const ledsager: Record<string, string> = {};
  for (const [slot, opts] of Object.entries(WORKSHOP_LEDSAGER_FIELDS)) {
    ledsager[slot] = resolveFieldName(fieldNames, opts);
  }
  return {
    navn: resolveFieldName(fieldNames, NAVN_FIELDS),
    alder: resolveFieldName(fieldNames, ALDER_FIELD_OPTIONS),
    barnVoksen: resolveFieldName(fieldNames, BARN_VOKSEN_FIELDS),
    brugernavn: resolveFieldName(fieldNames, BRUGERNAVN_FIELDS),
    email: resolveFieldName(fieldNames, EMAIL_FIELDS),
    familie: resolveFieldName(fieldNames, FAMILIE_FIELDS),
    workshop,
    ledsager,
  };
}

function getCurrentYear(): number {
  return getKursusYear();
}

export async function getAftengrupperOptions(): Promise<string[]> {
  const detailed = await getAftengrupperOptionsDetailed();
  return detailed.map((o) => o.name);
}

export interface AftengruppeOption {
  name: string;
  max: number | null;
  current: number;
  soldOut: boolean;
}

function parseMaxValue(raw: string | null): number | null {
  if (!raw) return null;
  const normalized = raw.replace(",", ".").trim();
  const n = parseFloat(normalized);
  return Number.isFinite(n) ? n : null;
}

export async function getAftengrupperOptionsDetailed(): Promise<AftengruppeOption[]> {
  const names = WORKSHOPOVERSIGT_OPTION_FIELDS.aftengrupper;
  const workshopoversigtRecords = await fetchTableRecords(TABLE_WORKSHOPOVERSIGT);
  const yearRecords = await fetchTableRecords(getYearTableId(getCurrentYear()));

  const maxByOption = new Map<string, number | null>();
  for (const rec of workshopoversigtRecords) {
    const vals = getWorkshopValues(rec, names);
    if (vals.length === 0) continue;
    const maxVal = parseMaxValue(getFieldValue(rec, WORKSHOPOVERSIGT_MAX_FIELDS));
    for (const v of vals) {
      const key = v.trim();
      if (!key) continue;
      if (!maxByOption.has(key)) maxByOption.set(key, maxVal);
    }
  }

  const countByOption = new Map<string, number>();
  for (const rec of yearRecords) {
    const selected = getFieldValue(rec, ACTIVITY_FIELD_OPTIONS.aftengrupper);
    const key = selected?.trim();
    if (!key) continue;
    countByOption.set(key, (countByOption.get(key) || 0) + 1);
    if (!maxByOption.has(key)) maxByOption.set(key, null);
  }

  const allOptions = Array.from(maxByOption.keys()).sort((a, b) => a.localeCompare(b));
  return allOptions.map((name) => {
    const max = maxByOption.get(name) ?? null;
    const current = countByOption.get(name) || 0;
    return {
      name,
      max,
      current,
      soldOut: max !== null ? current >= max : false,
    };
  });
}

export interface ActivityRecord {
  name: string;
  value: string;
  alder?: string;
}

export async function getActivityParticipantsFromYearTable(
  fieldKey: ActivityFieldKey,
  year?: number
): Promise<string[]> {
  const y = year ?? getCurrentYear();
  const tableId = getYearTableId(y);
  const records = await fetchTableRecords(tableId);
  const result: ActivityRecord[] = [];
  for (const rec of records) {
    const navn = getFieldValue(rec, NAVN_FIELDS);
    const val = getFieldValue(rec, ACTIVITY_FIELD_OPTIONS[fieldKey]);
    const alder = getFieldValue(rec, ALDER_FIELD_OPTIONS);
    if (!val?.trim()) continue;
    result.push({ name: navn || "Ukendt", value: val, alder: alder || undefined });
  }
  if (fieldKey === "aftengrupper") {
    const byOption = new Map<string, string[]>();
    for (const { name, value } of result) {
      const opt = value || "Ukendt gruppe";
      const list = byOption.get(opt) || [];
      list.push(name);
      byOption.set(opt, list);
    }
    return Array.from(byOption.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([opt, names]) => `${opt}: ${names.join(", ")}`);
  }
  return result
    .map((r) => (r.alder ? `${r.name} (${r.alder})` : r.name))
    .filter(Boolean)
    .sort();
}

export async function getNamesFromYearTableForEmail(
  email: string,
  query?: string
): Promise<string[]> {
  const year = getCurrentYear();
  const tableId = getYearTableId(year);
  const records = await fetchTableRecords(tableId);
  const names = new Set<string>();
  const q = query?.trim().toLowerCase() ?? "";
  for (const rec of records) {
    const recEmail = getEmailFromRecord(rec);
    if (recEmail?.toLowerCase() !== email.toLowerCase()) continue;
    const navn = getFieldValue(rec, NAVN_FIELDS);
    if (!navn?.trim()) continue;
    if (!q || navn.toLowerCase().includes(q)) {
      names.add(navn.trim());
    }
  }
  return Array.from(names).sort((a, b) => a.localeCompare(b));
}

export async function findRecordInYearTableByNavnAndEmail(
  navn: string,
  email: string
): Promise<AirtableRecord | null> {
  const year = getCurrentYear();
  const tableId = getYearTableId(year);
  const records = await fetchTableRecords(tableId);
  const navnNorm = navn.trim();
  for (const rec of records) {
    const recEmail = getEmailFromRecord(rec);
    if (recEmail?.toLowerCase() !== email.toLowerCase()) continue;
    const recNavn = getFieldValue(rec, NAVN_FIELDS);
    if (recNavn?.trim() === navnNorm) return rec;
  }
  return null;
}

async function getTableFieldNames(tableId: string): Promise<Set<string>> {
  return getFkTableFieldNames(tableId);
}

export async function getYearTableFieldNames(): Promise<string[]> {
  const year = getCurrentYear();
  const tableId = getYearTableId(year);
  const names = await getTableFieldNames(tableId);
  return Array.from(names).sort();
}

export async function addToYearTableActivity(
  fieldKey: ActivityFieldKey,
  navn: string,
  email: string,
  options?: { alder?: string; valgtOption?: string; type?: string }
): Promise<void> {
  const year = getCurrentYear();
  const tableId = getYearTableId(year);
  const record = await findRecordInYearTableByNavnAndEmail(navn.trim(), email.trim());
  if (!record) {
    throw new Error("Person ikke fundet. Tilmeld først workshops for at tilføje til aktiviteter.");
  }
  const fieldNames = await getTableFieldNames(tableId);
  const activityFieldName = resolveFieldName(fieldNames, ACTIVITY_FIELD_OPTIONS[fieldKey]);
  const alderFieldName = resolveFieldName(fieldNames, ALDER_FIELD_OPTIONS);
  const barnVoksenFieldName = resolveFieldName(fieldNames, BARN_VOKSEN_FIELDS);
  const fields: Record<string, string | number> = {};
  if (options?.type?.trim()) {
    fields[barnVoksenFieldName] = options.type.trim();
  }
  if (options?.alder?.trim()) {
    const alderNum = parseInt(options.alder.trim(), 10);
    fields[alderFieldName] = !isNaN(alderNum) ? alderNum : options.alder.trim();
  }
  if (fieldKey === "aftengrupper" && options?.valgtOption?.trim()) {
    fields[activityFieldName] = options.valgtOption.trim();
  } else if (fieldKey === "gyserløb" || SHELTERTUR_FIELD_KEYS.includes(fieldKey)) {
    fields[activityFieldName] = "Ja";
    if (SHELTERTUR_FIELD_KEYS.includes(fieldKey)) {
      for (const otherKey of SHELTERTUR_FIELD_KEYS) {
        if (otherKey === fieldKey) continue;
        const otherFieldName = resolveFieldName(fieldNames, ACTIVITY_FIELD_OPTIONS[otherKey]);
        fields[otherFieldName] = "";
      }
    }
  }
  await updateAirtableRecord(tableId, record.id, fields);
}

// Behold for bagudkompatibilitet – læser nu fra årstabellen
export async function getWorkshopoversigtParticipants(
  fieldKey: ActivityFieldKey
): Promise<string[]> {
  return getActivityParticipantsFromYearTable(fieldKey);
}

export interface AdminFamilySummary {
  login: string;
  displayFamilie: string;
  memberCount: number;
  brugerRecordId: string | null;
  workshopsTilmeldt: boolean;
}

export interface FamilyMember {
  navn: string;
  workshop1: string | null;
  workshop2: string | null;
  workshop3: string | null;
  workshop4: string | null;
  voksen: string | null;
  ledsager1: string | null;
  ledsager2: string | null;
  ledsager3: string | null;
  ledsager4: string | null;
  aftengrupper: string | null;
  bornegrupper: string | null;
  alder: number | null;
  type?: string | null;
}

export interface FamilyMemberRecord extends FamilyMember {
  recordId: string;
}

function getFirstWorkshopValue(record: AirtableRecord, possibleNames: string[]): string | null {
  const values = getWorkshopValues(record, possibleNames);
  return values.length > 0 ? values[0] : null;
}

/** Alle familier grupperet på login (brugernavn / familie-felt) til super-admin. */
export async function listAdminFamilySummaries(): Promise<AdminFamilySummary[]> {
  const records = await fetchAllRecords();
  const byLogin = new Map<
    string,
    { login: string; displayFamilie: string; memberCount: number }
  >();

  for (const record of records) {
    const brugernavn = getFieldValue(record, BRUGERNAVN_FIELDS);
    const fam = getFieldValue(record, FAMILIE_FIELDS);
    const loginRaw = brugernavn || fam;
    if (!loginRaw) continue;
    const loginKey = normalizeLoginName(loginRaw).toLowerCase();
    const entry = byLogin.get(loginKey) || {
      login: normalizeLoginName(loginRaw),
      displayFamilie: fam || loginRaw,
      memberCount: 0,
    };
    if (brugernavn) entry.login = normalizeLoginName(brugernavn);
    if (fam) entry.displayFamilie = fam;
    entry.memberCount += 1;
    byLogin.set(loginKey, entry);
  }

  try {
    const brugere = await fetchTableRecords(TABLE_BRUGERE);
    for (const record of brugere) {
      const brugerLogin = getFieldValue(record, BRUGERE_BRUGERNAVN_FIELDS);
      if (!brugerLogin) continue;
      const loginKey = normalizeLoginName(brugerLogin).toLowerCase();
      if (!byLogin.has(loginKey)) {
        byLogin.set(loginKey, {
          login: normalizeLoginName(brugerLogin),
          displayFamilie: brugerLogin,
          memberCount: 0,
        });
      }
    }
  } catch {
    // Brugere kan mangle
  }

  const summaries: AdminFamilySummary[] = [];
  for (const entry of Array.from(byLogin.values())) {
    const bruger = await getBrugerByLogin(entry.login);
    summaries.push({
      login: entry.login,
      displayFamilie: entry.displayFamilie,
      memberCount: entry.memberCount,
      brugerRecordId: bruger?.recordId || null,
      workshopsTilmeldt: Boolean(bruger?.workshopsTilmeldt),
    });
  }

  return summaries.sort((a, b) =>
    a.displayFamilie.localeCompare(b.displayFamilie, "da")
  );
}

export async function getFamilyMemberRecordsByLogin(
  login: string
): Promise<FamilyMemberRecord[]> {
  const normalized = normalizeLoginName(login);
  const records = await fetchAllRecords();
  const members: FamilyMemberRecord[] = [];

  for (const record of records) {
    if (!loginMatchesRecord(record, normalized)) continue;
    const navn = getFieldValue(record, NAVN_FIELDS);
    if (!navn?.trim()) continue;

    members.push({
      recordId: record.id,
      navn: navn.trim(),
      workshop1: getFirstWorkshopValue(record, WORKSHOP_FIELDS.workshop1),
      workshop2: getFirstWorkshopValue(record, WORKSHOP_FIELDS.workshop2),
      workshop3: getFirstWorkshopValue(record, WORKSHOP_FIELDS.workshop3),
      workshop4: getFirstWorkshopValue(record, WORKSHOP_FIELDS.workshop4),
      voksen: getFirstWorkshopValue(record, WORKSHOP_FIELDS.voksen),
      ledsager1: getFirstWorkshopValue(record, WORKSHOP_LEDSAGER_FIELDS.workshop1),
      ledsager2: getFirstWorkshopValue(record, WORKSHOP_LEDSAGER_FIELDS.workshop2),
      ledsager3: getFirstWorkshopValue(record, WORKSHOP_LEDSAGER_FIELDS.workshop3),
      ledsager4: getFirstWorkshopValue(record, WORKSHOP_LEDSAGER_FIELDS.workshop4),
      aftengrupper: getFieldValue(record, ACTIVITY_FIELD_OPTIONS.aftengrupper),
      bornegrupper: getBornegruppeFromRecord(record),
      type: getFieldValue(record, BARN_VOKSEN_FIELDS),
      alder: parseAge(getFieldValue(record, ALDER_FIELD_OPTIONS)),
    });
  }

  return members.sort((a, b) => a.navn.localeCompare(b.navn, "da"));
}

export async function getFamilyMembers(familyName: string): Promise<FamilyMember[]> {
  const records = await fetchAllRecords();
  const members: FamilyMember[] = [];

  for (const record of records) {
    const fam = getFieldValue(record, FAMILIE_FIELDS);
    if (fam?.toLowerCase() !== familyName.toLowerCase()) continue;

    const navn = getFieldValue(record, NAVN_FIELDS) || "Ukendt";
    const workshop1 = getFirstWorkshopValue(record, WORKSHOP_FIELDS.workshop1);
    const workshop2 = getFirstWorkshopValue(record, WORKSHOP_FIELDS.workshop2);
    const workshop3 = getFirstWorkshopValue(record, WORKSHOP_FIELDS.workshop3);
    const workshop4 = getFirstWorkshopValue(record, WORKSHOP_FIELDS.workshop4);
    const voksen = getFirstWorkshopValue(record, WORKSHOP_FIELDS.voksen);
    const ledsager1 = getFirstWorkshopValue(record, WORKSHOP_LEDSAGER_FIELDS.workshop1);
    const ledsager2 = getFirstWorkshopValue(record, WORKSHOP_LEDSAGER_FIELDS.workshop2);
    const ledsager3 = getFirstWorkshopValue(record, WORKSHOP_LEDSAGER_FIELDS.workshop3);
    const ledsager4 = getFirstWorkshopValue(record, WORKSHOP_LEDSAGER_FIELDS.workshop4);
    const aftengrupper = getFieldValue(record, ACTIVITY_FIELD_OPTIONS.aftengrupper);
    const bornegrupper = getBornegruppeFromRecord(record);
    const type = getFieldValue(record, BARN_VOKSEN_FIELDS);
    const alder = parseAge(getFieldValue(record, ALDER_FIELD_OPTIONS));

    members.push({
      navn,
      workshop1,
      workshop2,
      workshop3,
      workshop4,
      voksen,
      ledsager1,
      ledsager2,
      ledsager3,
      ledsager4,
      aftengrupper,
      bornegrupper,
      alder,
      type,
    });
  }

  return members;
}

export async function getFamilyMembersByEmail(email: string): Promise<FamilyMember[]> {
  const login = normalizeLoginName(email);
  const byLogin = await getFamilyMembersByLogin(login);
  if (byLogin.length > 0) return byLogin;

  // Login bruges ofte som familienavn (fx «Hygge») — hent også via Familie-feltet.
  const byFamilieNavn = await getFamilyMembers(login);
  if (byFamilieNavn.length > 0) return byFamilieNavn;

  const familyLabel = await getFamilyByLogin(login);
  if (
    familyLabel &&
    normalizeLoginName(familyLabel).toLowerCase() !== login.toLowerCase()
  ) {
    const byFamily = await getFamilyMembers(familyLabel);
    if (byFamily.length > 0) return byFamily;
  }

  return [];
}

function mergeFamilyMemberRow(a: FamilyMember, b: FamilyMember): FamilyMember {
  const pick = (x: string | null, y: string | null) => (x?.trim() ? x : y);
  return {
    navn: a.navn,
    workshop1: pick(a.workshop1, b.workshop1),
    workshop2: pick(a.workshop2, b.workshop2),
    workshop3: pick(a.workshop3, b.workshop3),
    workshop4: pick(a.workshop4, b.workshop4),
    voksen: pick(a.voksen, b.voksen),
    ledsager1: pick(a.ledsager1, b.ledsager1),
    ledsager2: pick(a.ledsager2, b.ledsager2),
    ledsager3: pick(a.ledsager3, b.ledsager3),
    ledsager4: pick(a.ledsager4, b.ledsager4),
    aftengrupper: pick(a.aftengrupper, b.aftengrupper),
    bornegrupper: pick(a.bornegrupper, b.bornegrupper),
    alder: a.alder ?? b.alder,
    type: a.type ?? b.type,
  };
}

export async function getFamilyMembersByLogin(login: string): Promise<FamilyMember[]> {
  const records = await fetchAllRecords();
  const byName = new Map<string, FamilyMember>();

  for (const record of records) {
    if (!loginMatchesRecord(record, login)) continue;

    const navn = getFieldValue(record, NAVN_FIELDS)?.trim();
    if (!navn) continue;

    const workshop1 = getFirstWorkshopValue(record, WORKSHOP_FIELDS.workshop1);
    const workshop2 = getFirstWorkshopValue(record, WORKSHOP_FIELDS.workshop2);
    const workshop3 = getFirstWorkshopValue(record, WORKSHOP_FIELDS.workshop3);
    const workshop4 = getFirstWorkshopValue(record, WORKSHOP_FIELDS.workshop4);
    const voksen = getFirstWorkshopValue(record, WORKSHOP_FIELDS.voksen);
    const ledsager1 = getFirstWorkshopValue(record, WORKSHOP_LEDSAGER_FIELDS.workshop1);
    const ledsager2 = getFirstWorkshopValue(record, WORKSHOP_LEDSAGER_FIELDS.workshop2);
    const ledsager3 = getFirstWorkshopValue(record, WORKSHOP_LEDSAGER_FIELDS.workshop3);
    const ledsager4 = getFirstWorkshopValue(record, WORKSHOP_LEDSAGER_FIELDS.workshop4);
    const aftengrupper = getFieldValue(record, ACTIVITY_FIELD_OPTIONS.aftengrupper);
    const bornegrupper = getBornegruppeFromRecord(record);
    const type = getFieldValue(record, BARN_VOKSEN_FIELDS);
    const alder = parseAge(getFieldValue(record, ALDER_FIELD_OPTIONS));

    const member: FamilyMember = {
      navn,
      workshop1,
      workshop2,
      workshop3,
      workshop4,
      voksen,
      ledsager1,
      ledsager2,
      ledsager3,
      ledsager4,
      aftengrupper,
      bornegrupper,
      alder,
      type,
    };

    const key = normalizeMemberName(navn);
    const existing = byName.get(key);
    byName.set(key, existing ? mergeFamilyMemberRow(existing, member) : member);
  }

  return Array.from(byName.values()).sort((a, b) => a.navn.localeCompare(b.navn, "da"));
}

interface FamilyRaceMember {
  navn: string;
  alder: number | null;
}

interface FamilyRaceFamily {
  familie: string;
  members: FamilyRaceMember[];
}

interface FamilyRaceHold {
  holdnavn: string;
  families: FamilyRaceFamily[];
  count: number;
  childAgeBuckets: Set<string>;
}

export interface FamilyRaceInfo {
  holdnavn: string;
  membersText: string;
}

export interface FamilyRaceFamilyGroup {
  familyName: string;
  members: string[];
}

export interface FamilyRaceHoldView {
  recordId: string;
  holdnavn: string;
  membersText: string;
  families: FamilyRaceFamilyGroup[];
}

function toAgeBucket(age: number): string {
  if (age <= 5) return "3-5";
  if (age <= 8) return "6-8";
  if (age <= 11) return "9-11";
  if (age <= 14) return "12-14";
  return "15+";
}

function parseAge(raw: string | null): number | null {
  if (raw == null || raw === "") return null;
  const n = parseInt(String(raw).trim(), 10);
  return Number.isNaN(n) ? null : n;
}

function memberLine(member: FamilyRaceMember): string {
  return member.alder !== null ? `${member.navn} (${member.alder} år)` : member.navn;
}

function familyLine(family: FamilyRaceFamily): string {
  const members = family.members.map(memberLine).join(", ");
  return `${family.familie}: ${members}`;
}

function holdMembersText(hold: FamilyRaceHold): string {
  return hold.families
    .slice()
    .sort((a, b) => a.familie.localeCompare(b.familie))
    .map(familyLine)
    .join("\n");
}

function parseFamilyRaceMembersText(membersText: string): FamilyRaceFamilyGroup[] {
  return membersText
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const idx = line.indexOf(":");
      if (idx === -1) return { familyName: line, members: [] };
      const familyName = line.slice(0, idx).trim();
      const membersRaw = line.slice(idx + 1).trim();
      const members = membersRaw
        ? membersRaw
            .split(",")
            .map((m) => m.trim())
            .filter(Boolean)
        : [];
      return { familyName, members };
    });
}

function buildFamilyRaceMembersText(families: FamilyRaceFamilyGroup[]): string {
  return families
    .slice()
    .sort((a, b) => a.familyName.localeCompare(b.familyName))
    .map((f) => `${f.familyName}: ${f.members.join(", ")}`)
    .join("\n");
}

function chooseHoldCount(totalParticipants: number): number {
  if (totalParticipants <= 0) return 1;
  const minHolds = Math.max(1, Math.ceil(totalParticipants / 12));
  const maxHolds = Math.max(minHolds, Math.floor(totalParticipants / 10));
  let best = minHolds;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let h = minHolds; h <= maxHolds; h++) {
    const avg = totalParticipants / h;
    const score = Math.abs(avg - 11);
    if (score < bestScore) {
      bestScore = score;
      best = h;
    }
  }
  return best;
}

function buildFamilyRaceHolds(families: FamilyRaceFamily[]): FamilyRaceHold[] {
  const totalParticipants = families.reduce((sum, f) => sum + f.members.length, 0);
  const holdCount = chooseHoldCount(totalParticipants);
  const targetSize = totalParticipants / holdCount;
  const holds: FamilyRaceHold[] = Array.from({ length: holdCount }, (_, i) => ({
    holdnavn: `Hold ${i + 1}`,
    families: [],
    count: 0,
    childAgeBuckets: new Set<string>(),
  }));

  const sortedFamilies = families
    .slice()
    .sort((a, b) => {
      const aChildren = a.members.filter((m) => m.alder !== null).length;
      const bChildren = b.members.filter((m) => m.alder !== null).length;
      return bChildren - aChildren || b.members.length - a.members.length;
    });

  for (const family of sortedFamilies) {
    const familyBuckets = new Set(
      family.members
        .filter((m) => m.alder !== null)
        .map((m) => toAgeBucket(m.alder as number))
    );

    let bestIdx = 0;
    let bestScore = Number.POSITIVE_INFINITY;
    for (let i = 0; i < holds.length; i++) {
      const hold = holds[i];
      const newCount = hold.count + family.members.length;
      const overCapacityPenalty = newCount > 12 ? (newCount - 12) * 100 : 0;
      const underTargetPenalty = Math.max(0, targetSize - newCount);
      let overlap = 0;
      familyBuckets.forEach((b) => {
        if (hold.childAgeBuckets.has(b)) overlap += 1;
      });
      const overlapBonus = overlap * 2;
      const score = overCapacityPenalty + underTargetPenalty - overlapBonus + hold.count * 0.2;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    const chosen = holds[bestIdx];
    chosen.families.push(family);
    chosen.count += family.members.length;
    familyBuckets.forEach((b) => chosen.childAgeBuckets.add(b));
  }

  return holds;
}

function isFamilieloebHoldValue(value: string | null | undefined): boolean {
  return !!value?.trim().match(/^Hold\s+\d+/i);
}

function isBornegruppeAgeValue(value: string | null | undefined): boolean {
  return !!value?.trim().toLowerCase().startsWith("gruppe ");
}

function getFamilieloebHoldFromRecord(rec: AirtableRecord): string | null {
  const value = getFieldValue(rec, RECORD_2026_FAMILIELOEB_HOLD_FIELDS);
  if (!value || !isFamilieloebHoldValue(value)) return null;
  const match = value.trim().match(/^Hold\s+(\d+)/i);
  return match ? `Hold ${match[1]}` : value.trim();
}

export function getBornegruppeFromRecord(rec: AirtableRecord): string | null {
  const value = getFieldValue(rec, BORNEGRUPPER_FIELDS);
  if (!value || !isBornegruppeAgeValue(value)) return null;
  return value.trim();
}

export function getDisplayFirstName(navn: string): string {
  return navn.trim().split(/\s+/)[0] || navn;
}

function normalizeBornegruppeName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

function compareBornegruppeNames(a: string, b: string): number {
  const num = (name: string) => {
    const match = name.match(/gruppe\s+(\d+)/i);
    return match ? parseInt(match[1], 10) : 0;
  };
  return num(a) - num(b) || a.localeCompare(b, "da");
}

export interface BornegruppeOverviewBlock {
  gruppeNavn: string;
  familyFirstNames: string[];
  otherFirstNames: string[];
}

export async function getBornegruppeMembers(gruppeNavn: string): Promise<{ navn: string }[]> {
  const target = normalizeBornegruppeName(gruppeNavn);
  const records = await fetchAllRecords();
  const members: { navn: string }[] = [];

  for (const record of records) {
    const bornegrupper = getBornegruppeFromRecord(record);
    if (!bornegrupper || normalizeBornegruppeName(bornegrupper) !== target) continue;
    const navn = getFieldValue(record, NAVN_FIELDS);
    if (!navn) continue;
    members.push({ navn });
  }

  return members.sort((a, b) =>
    getDisplayFirstName(a.navn).localeCompare(getDisplayFirstName(b.navn), "da")
  );
}

export async function getFamilyBornegruppeOverview(email: string): Promise<BornegruppeOverviewBlock[]> {
  const familyMembers = await getFamilyMembersByEmail(email);
  const familyChildren = familyMembers.filter((member) => member.bornegrupper);
  const uniqueGroups = Array.from(
    new Map(
      familyChildren.map((member) => [
        normalizeBornegruppeName(member.bornegrupper!),
        member.bornegrupper!,
      ])
    ).values()
  );

  const blocks: BornegruppeOverviewBlock[] = [];

  for (const gruppeNavn of uniqueGroups) {
    const allInGroup = await getBornegruppeMembers(gruppeNavn);
    const familyInGroup = familyChildren.filter(
      (member) =>
        normalizeBornegruppeName(member.bornegrupper!) === normalizeBornegruppeName(gruppeNavn)
    );
    const familyFullNames = new Set(familyInGroup.map((member) => member.navn.trim().toLowerCase()));

    const familyFirstNames = familyInGroup.map((member) => getDisplayFirstName(member.navn));
    const otherFirstNames = allInGroup
      .filter((member) => !familyFullNames.has(member.navn.trim().toLowerCase()))
      .map((member) => getDisplayFirstName(member.navn))
      .sort((a, b) => a.localeCompare(b, "da"));

    blocks.push({ gruppeNavn, familyFirstNames, otherFirstNames });
  }

  return blocks.sort((a, b) => compareBornegruppeNames(a.gruppeNavn, b.gruppeNavn));
}

function compareHoldNames(a: string, b: string): number {
  const num = (name: string) => {
    const match = name.match(/\d+/);
    return match ? parseInt(match[0], 10) : 0;
  };
  return num(a) - num(b) || a.localeCompare(b, "da");
}

function normalizeFamilieKey(familie: string): string {
  return familie.trim().replace(/\s+/g, " ").toLowerCase();
}

function pickFamilyHoldFromVotes(holdVotes: Map<string, number>): string | null {
  const sorted = Array.from(holdVotes.entries()).sort(
    (a, b) => b[1] - a[1] || compareHoldNames(a[0], b[0])
  );
  return sorted[0]?.[0] ?? null;
}

function familieKeysMatch(a: string, b: string): boolean {
  return normalizeFamilieKey(a) === normalizeFamilieKey(b);
}

async function getFamiliesFrom2026Records(
  records: AirtableRecord[]
): Promise<Map<string, { familie: string; members: AirtableRecord[] }>> {
  const families = new Map<string, { familie: string; members: AirtableRecord[] }>();
  for (const rec of records) {
    const familie = getFieldValue(rec, FAMILIE_FIELDS)?.trim();
    if (!familie) continue;
    const key = normalizeFamilieKey(familie);
    const group = families.get(key) || { familie, members: [] };
    group.members.push(rec);
    families.set(key, group);
  }
  return families;
}

function getCanonicalHoldForFamilyMembers(members: AirtableRecord[]): string | null {
  const holdVotes = new Map<string, number>();
  for (const rec of members) {
    const hold = getFamilieloebHoldFromRecord(rec);
    if (!hold) continue;
    holdVotes.set(hold, (holdVotes.get(hold) || 0) + 1);
  }
  return pickFamilyHoldFromVotes(holdVotes);
}

export async function consolidateFamilieloebFamiliesIn2026(): Promise<number> {
  const yearTable = getActiveYearTableId();
  const records = await fetchTableRecords(yearTable);
  const fieldNames = await getTableFieldNames(yearTable);
  const holdField = resolveFieldName(fieldNames, RECORD_2026_FAMILIELOEB_HOLD_FIELDS);
  const families = await getFamiliesFrom2026Records(records);

  let updated = 0;
  for (const { members } of Array.from(families.values())) {
    const canonicalHold = getCanonicalHoldForFamilyMembers(members);
    if (!canonicalHold) continue;

    for (const rec of members) {
      const currentHold = getFamilieloebHoldFromRecord(rec);
      if (currentHold === canonicalHold) continue;
      await updateAirtableRecord(getActiveYearTableId(), rec.id, {
        [holdField]: canonicalHold,
      });
      updated += 1;
    }
  }
  return updated;
}

async function getFamilyRaceHoldsFrom2026HoldField(): Promise<FamilyRaceHold[]> {
  const records = await fetchTableRecords(getActiveYearTableId());
  const families = await getFamiliesFrom2026Records(records);
  const byHold = new Map<string, Map<string, FamilyRaceMember[]>>();

  for (const { familie, members } of Array.from(families.values())) {
    const canonicalHold = getCanonicalHoldForFamilyMembers(members);
    if (!canonicalHold) continue;

    let familiesOnHold = byHold.get(canonicalHold);
    if (!familiesOnHold) {
      familiesOnHold = new Map();
      byHold.set(canonicalHold, familiesOnHold);
    }

    const familyMembers: FamilyRaceMember[] = [];
    for (const rec of members) {
      const navn = getFieldValue(rec, NAVN_FIELDS)?.trim();
      if (!navn) continue;
      familyMembers.push({
        navn,
        alder: parseAge(getFieldValue(rec, ALDER_FIELD_OPTIONS)),
      });
    }
    if (familyMembers.length > 0) {
      familiesOnHold.set(familie, familyMembers);
    }
  }

  return Array.from(byHold.entries())
    .map(([holdnavn, familiesMap]) => {
      const familiesList = Array.from(familiesMap.entries()).map(([familie, members]) => ({
        familie,
        members,
      }));
      return {
        holdnavn,
        families: familiesList,
        count: familiesList.reduce((sum, family) => sum + family.members.length, 0),
        childAgeBuckets: new Set<string>(),
      };
    })
    .sort((a, b) => compareHoldNames(a.holdnavn, b.holdnavn));
}

async function writeFamilieloebHoldsToAirtable(holds: FamilyRaceHold[]): Promise<FamilyRaceInfo[]> {
  const fieldNames = await getTableFieldNames(TABLE_FAMILIELOEB);
  const holdField = resolveFieldName(fieldNames, FAMILIELOEB_HOLD_FIELDS);
  const medlemmerField = resolveFieldName(fieldNames, FAMILIELOEB_MEDLEMMER_FIELDS);

  const existing = await fetchTableRecords(TABLE_FAMILIELOEB);
  const byHoldName = new Map<string, string>();
  for (const rec of existing) {
    const name = getFieldValue(rec, FAMILIELOEB_HOLD_FIELDS);
    if (name?.trim()) byHoldName.set(name.trim(), rec.id);
  }

  const activeHoldNames = new Set(holds.map((hold) => hold.holdnavn));
  const infos: FamilyRaceInfo[] = [];

  for (const hold of holds) {
    const membersText = holdMembersText(hold);
    const fields: Record<string, string> = {
      [holdField]: hold.holdnavn,
      [medlemmerField]: membersText,
    };
    const existingId = byHoldName.get(hold.holdnavn);
    if (existingId) {
      await updateAirtableRecord(TABLE_FAMILIELOEB, existingId, fields);
    } else {
      await createAirtableRecord(TABLE_FAMILIELOEB, fields);
    }
    infos.push({ holdnavn: hold.holdnavn, membersText });
  }

  for (const rec of existing) {
    const holdnavn = getFieldValue(rec, FAMILIELOEB_HOLD_FIELDS)?.trim();
    if (!holdnavn || activeHoldNames.has(holdnavn)) continue;
    await updateAirtableRecord(TABLE_FAMILIELOEB, rec.id, {
      [medlemmerField]: "",
    });
  }

  return infos;
}

export type ManualFamilyRaceHold = {
  holdnavn: string;
  families: Array<{ familie: string; members: Array<{ navn: string; alder: number | null }> }>;
};

export async function syncFamilieloebFromManualHolds(
  holds: ManualFamilyRaceHold[]
): Promise<FamilyRaceInfo[]> {
  const fullHolds: FamilyRaceHold[] = holds.map((hold) => ({
    holdnavn: hold.holdnavn,
    families: hold.families,
    count: hold.families.reduce((sum, family) => sum + family.members.length, 0),
    childAgeBuckets: new Set<string>(),
  }));
  return writeFamilieloebHoldsToAirtable(fullHolds);
}

export async function syncFamilieloebAssignments(): Promise<FamilyRaceInfo[]> {
  await consolidateFamilieloebFamiliesIn2026();
  const holds = await getFamilyRaceHoldsFrom2026HoldField();
  if (holds.length === 0) {
    throw new Error(
      "Ingen familieløb-hold fundet i 2026-tabellen. Udfyld feltet «Familieløb» med Hold 1, Hold 2 osv."
    );
  }
  return writeFamilieloebHoldsToAirtable(holds);
}

export async function setFamilieloebHoldForFamily(
  familyName: string,
  holdnavn: string
): Promise<void> {
  const normalizedFamily = normalizeFamilieKey(familyName);
  const normalizedHold = holdnavn.trim().match(/^Hold\s+(\d+)/i)
    ? `Hold ${holdnavn.trim().match(/^Hold\s+(\d+)/i)![1]}`
    : holdnavn.trim();
  const records = await fetchTableRecords(TABLE_2026);
  const fieldNames = await getTableFieldNames(TABLE_2026);
  const holdField = resolveFieldName(fieldNames, RECORD_2026_FAMILIELOEB_HOLD_FIELDS);

  for (const rec of records) {
    const familie = getFieldValue(rec, FAMILIE_FIELDS)?.trim();
    if (!familie || normalizeFamilieKey(familie) !== normalizedFamily) continue;
    await updateAirtableRecord(TABLE_2026, rec.id, {
      [holdField]: normalizedHold,
    });
  }
}

async function readFamilieloebHoldsFromAirtable(): Promise<FamilyRaceHoldView[]> {
  const records = await fetchTableRecords(TABLE_FAMILIELOEB);
  const result: FamilyRaceHoldView[] = [];
  for (const rec of records) {
    const holdnavn = getFieldValue(rec, FAMILIELOEB_HOLD_FIELDS);
    if (!holdnavn?.trim()) continue;
    const membersText = getFieldValue(rec, FAMILIELOEB_MEDLEMMER_FIELDS) || "";
    result.push({
      recordId: rec.id,
      holdnavn: holdnavn.trim(),
      membersText,
      families: parseFamilyRaceMembersText(membersText),
    });
  }
  return result.sort((a, b) => compareHoldNames(a.holdnavn, b.holdnavn));
}

export async function getFamilieloebInfoByEmail(email: string): Promise<FamilyRaceInfo | null> {
  const records = await fetchTableRecords(TABLE_2026);
  let familyName: string | null = null;
  for (const rec of records) {
    const recEmail = getEmailFromRecord(rec);
    if (recEmail?.toLowerCase() !== email.toLowerCase()) continue;
    familyName = getFieldValue(rec, FAMILIE_FIELDS);
    if (familyName) break;
  }
  if (!familyName) return null;

  const familyKey = normalizeFamilieKey(familyName);
  const familyMembers = records.filter((rec) => {
    const familie = getFieldValue(rec, FAMILIE_FIELDS);
    return familie && normalizeFamilieKey(familie) === familyKey;
  });
  const holdnavn = getCanonicalHoldForFamilyMembers(familyMembers);
  if (!holdnavn) {
    const holds = await readFamilieloebHoldsFromAirtable();
    for (const hold of holds) {
      if (hold.membersText.toLowerCase().includes(`${familyName.toLowerCase()}:`)) {
        return { holdnavn: hold.holdnavn, membersText: hold.membersText };
      }
    }
    return null;
  }

  const holds = await readFamilieloebHoldsFromAirtable();
  const hold = holds.find((item) => item.holdnavn === holdnavn);
  if (hold) return { holdnavn: hold.holdnavn, membersText: hold.membersText };

  const familyHolds = await getFamilyRaceHoldsFrom2026HoldField();
  const match = familyHolds.find((item) => item.holdnavn === holdnavn);
  if (!match) return { holdnavn, membersText: "" };
  return { holdnavn, membersText: holdMembersText(match) };
}

export async function getAllFamilieloebHolds(): Promise<FamilyRaceHoldView[]> {
  return readFamilieloebHoldsFromAirtable();
}

export async function moveFamilyBetweenFamilieloebHolds(
  familyName: string,
  fromHold: string,
  toHold: string
): Promise<FamilyRaceHoldView[]> {
  if (!familyName.trim() || !fromHold.trim() || !toHold.trim() || fromHold === toHold) {
    return readFamilieloebHoldsFromAirtable();
  }

  const fieldNames = await getTableFieldNames(TABLE_FAMILIELOEB);
  const holdField = resolveFieldName(fieldNames, FAMILIELOEB_HOLD_FIELDS);
  const medlemmerField = resolveFieldName(fieldNames, FAMILIELOEB_MEDLEMMER_FIELDS);

  const records = await fetchTableRecords(TABLE_FAMILIELOEB);
  const byHold = new Map<string, AirtableRecord>();
  for (const rec of records) {
    const hold = getFieldValue(rec, FAMILIELOEB_HOLD_FIELDS);
    if (hold?.trim()) byHold.set(hold.trim(), rec);
  }

  const fromRec = byHold.get(fromHold);
  const toRec = byHold.get(toHold);
  if (!fromRec || !toRec) {
    throw new Error("Kunne ikke finde begge hold i Familieløbet.");
  }

  const fromFamilies = parseFamilyRaceMembersText(getFieldValue(fromRec, FAMILIELOEB_MEDLEMMER_FIELDS) || "");
  const toFamilies = parseFamilyRaceMembersText(getFieldValue(toRec, FAMILIELOEB_MEDLEMMER_FIELDS) || "");

  const idx = fromFamilies.findIndex((f) => familieKeysMatch(f.familyName, familyName));
  if (idx === -1) return readFamilieloebHoldsFromAirtable();

  const [moved] = fromFamilies.splice(idx, 1);
  if (!toFamilies.some((f) => familieKeysMatch(f.familyName, moved.familyName))) {
    toFamilies.push(moved);
  }

  await updateAirtableRecord(TABLE_FAMILIELOEB, fromRec.id, {
    [holdField]: fromHold,
    [medlemmerField]: buildFamilyRaceMembersText(fromFamilies),
  });

  await updateAirtableRecord(TABLE_FAMILIELOEB, toRec.id, {
    [holdField]: toHold,
    [medlemmerField]: buildFamilyRaceMembersText(toFamilies),
  });

  await setFamilieloebHoldForFamily(familyName, toHold);

  return readFamilieloebHoldsFromAirtable();
}

// --- Program-tabel (dagsprogrammer fra Airtable) ---
// Struktur: Én række per programpunkt med kolonner A Dag, A Dato, A Tid, A Titel, A Workshop

type WorkshopSlot = "workshop1" | "workshop2" | "workshop3" | "workshop4" | "voksen" | "aftengrupper" | "gyserløb" | "sheltertur";

export interface ProgramItemFromAirtable {
  tid?: string;
  titel: string;
  lokation?: string;
  workshopSlot?: WorkshopSlot;
  workshops?: string[];
  aldersgrupperItem?: boolean;
}

export interface DagProgramFromAirtable {
  dag: string;
  dato?: string;
  program: ProgramItemFromAirtable[];
}

const PROGRAM_DAG_FIELDS = ["A Dag", "Dag", "dag"];
const PROGRAM_DATO_FIELDS = ["A Dato", "Dato", "dato"];
const PROGRAM_TID_FIELDS = ["A Tid", "Tid", "tid"];
const PROGRAM_TITEL_FIELDS = ["A Titel", "Titel", "titel"];
const PROGRAM_WORKSHOP_FIELDS = ["A Workshop", "Workshop", "workshop"];
const PROGRAM_LOKATION_FIELDS = ["Lokation", "A Lokation", "lokation", "Location", "location"];

function getFieldValueFromRecord(rec: AirtableRecord, possibleNames: string[]): string | null {
  for (const name of possibleNames) {
    if (name in rec.fields && rec.fields[name]) {
      const value = rec.fields[name];
      if (typeof value === "string") return value.trim() || null;
      if (Array.isArray(value) && value.length > 0)
        return (typeof value[0] === "string" ? value[0] : String(value[0])).trim() || null;
      return String(value).trim() || null;
    }
  }
  return null;
}

function parseWorkshopValue(value: unknown): string[] {
  if (!value) return [];
  if (typeof value === "string") {
    return value
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (Array.isArray(value)) {
    return value
      .map((v) => (typeof v === "string" ? v.trim() : String(v).trim()))
      .filter(Boolean);
  }
  return [String(value).trim()].filter(Boolean);
}

function stripStjerneloebFromTitel(titel: string): string {
  return titel
    .replace(/\s*[-–—]\s*Stjerneløb\s*/gi, "")
    .replace(/\s*Stjerneløb\s*[-–—]?\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isAldersgrupperProgramTitel(titel: string): boolean {
  const t = titel.toLowerCase();
  return (
    t.includes("aldersopdelte") ||
    t.includes("børn i aldersgrupper") ||
    t.includes("børnegrupper")
  );
}

function getWorkshopSlotFromTitel(titel: string): WorkshopSlot | undefined {
  const t = titel.toLowerCase();
  if (t.includes("workshop 1") || t.includes("workshop1")) return "workshop1";
  if (t.includes("workshop 2") || t.includes("workshop2")) return "workshop2";
  if (t.includes("workshop 3") || t.includes("workshop3")) return "workshop3";
  if (t.includes("workshop 4") || t.includes("workshop4")) return "workshop4";
  if (t.includes("aftengrupper")) return "aftengrupper";
  if (t.includes("gyserløb") || t.includes("gyserlob")) return "gyserløb";
  if (t.includes("sheltertur")) return "sheltertur";
  if (t.includes("forældreworkshop") || t.includes("workshop forældre") || t.includes("voksen")) return "voksen";
  return undefined;
}

function timeToSortMinutes(tid: string): number {
  const m = tid.replace(/\./g, ":").match(/^(\d{1,2})[.:]?(\d{2})?/);
  if (!m) return 0;
  const h = parseInt(m[1], 10);
  const min = m[2] ? parseInt(m[2], 10) : 0;
  return h * 60 + min;
}

export async function getProgram(): Promise<DagProgramFromAirtable[]> {
  // 2027: program ligger i src/data/program.ts (PDF) indtil det evt. flyttes til Program-tabellen.
  if (getKursusYear() >= 2027) {
    return appendVoksencafeProgram(
      UGEPROGRAM.map((day) => ({
        dag: day.dag,
        dato: day.dato,
        program: day.program.map((item) => ({ ...item })),
      }))
    ) as DagProgramFromAirtable[];
  }

  const records = await fetchTableRecords(TABLE_PROGRAM);

  const dagOrder = ["Mandag", "Tirsdag", "Onsdag", "Torsdag", "Fredag", "Lørdag", "Søndag"];
  const byDag = new Map<string, AirtableRecord[]>();

  const dagNorm = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

  for (const rec of records) {
    const dagRaw = getFieldValueFromRecord(rec, PROGRAM_DAG_FIELDS);
    if (!dagRaw) continue;
    const dag = dagNorm(dagRaw);
    const list = byDag.get(dag) || [];
    list.push(rec);
    byDag.set(dag, list);
  }

  const result: DagProgramFromAirtable[] = [];

  for (const dag of dagOrder) {
    const dagRecords = byDag.get(dag);
    if (!dagRecords || dagRecords.length === 0) continue;

    const program: ProgramItemFromAirtable[] = [];
    let dato: string | null = null;

    for (const rec of dagRecords) {
      const tid = getFieldValueFromRecord(rec, PROGRAM_TID_FIELDS);
      const titel = getFieldValueFromRecord(rec, PROGRAM_TITEL_FIELDS);
      if (!titel) continue;

      if (!dato) dato = getFieldValueFromRecord(rec, PROGRAM_DATO_FIELDS);

      const workshopRaw = getFieldValueFromRecord(rec, PROGRAM_WORKSHOP_FIELDS);
      const workshops = workshopRaw ? parseWorkshopValue(workshopRaw) : undefined;
      const slot = getWorkshopSlotFromTitel(titel);

      let cleanTitel = titel;
      if (tid) {
        const timePattern = /\d{1,2}[.:]\d{2}(?:[-\s]\d{1,2}[.:]\d{2})?[.:\s–-]*\s*/gi;
        let prev: string;
        do {
          prev = cleanTitel;
          cleanTitel = cleanTitel.replace(timePattern, "").trim();
        } while (cleanTitel !== prev);
      }

      program.push({
        tid: tid || undefined,
        titel: isAldersgrupperProgramTitel(cleanTitel || titel)
          ? stripStjerneloebFromTitel(cleanTitel || titel)
          : cleanTitel || titel,
        lokation: getFieldValueFromRecord(rec, PROGRAM_LOKATION_FIELDS) || undefined,
        workshopSlot: slot,
        workshops: workshops?.length ? workshops : undefined,
        aldersgrupperItem: isAldersgrupperProgramTitel(cleanTitel || titel) || undefined,
      });
    }

    let sorted = program.sort((a, b) => {
      const ma = timeToSortMinutes(a.tid || "");
      const mb = timeToSortMinutes(b.tid || "");
      return ma - mb;
    });

    sorted = mergeSplitTimeItems(sorted);

    if (sorted.length > 0) {
      result.push({
        dag,
        dato: dato || undefined,
        program: sorted,
      });
    }
  }

  return appendVoksencafeProgram(result);
}

function mergeSplitTimeItems(program: ProgramItemFromAirtable[]): ProgramItemFromAirtable[] {
  const singleTime = /^\d{1,2}[.:]\d{2}$/;
  const result: ProgramItemFromAirtable[] = [];
  for (let i = 0; i < program.length; i++) {
    const curr = program[i];
    const next = program[i + 1];
    const currTid = (curr.tid || "").trim();
    const currTitel = (curr.titel || "").trim();
    const titelErKunTid = singleTime.test(currTitel) || currTitel === "";

    const kanMergeMedNext =
      next?.tid &&
      singleTime.test((next.tid || "").trim()) &&
      next.titel &&
      !singleTime.test((next.titel || "").trim());

    if (
      currTid &&
      singleTime.test(currTid) &&
      !currTid.includes("-") &&
      titelErKunTid &&
      kanMergeMedNext
    ) {
      result.push({
        tid: `${currTid}-${next.tid}`,
        titel: next.titel,
        lokation: next.lokation || curr.lokation,
        workshopSlot: next.workshopSlot,
        workshops: next.workshops,
        aldersgrupperItem: next.aldersgrupperItem || curr.aldersgrupperItem,
      });
      i++;
    } else if (
      currTid &&
      next?.tid &&
      !currTid.includes("-") &&
      (next.tid || "").trim() !== currTid &&
      curr.titel &&
      next.titel &&
      curr.titel.toLowerCase() === next.titel.toLowerCase()
    ) {
      result.push({
        tid: `${currTid}-${next.tid}`,
        titel: curr.titel,
        lokation: curr.lokation || next.lokation,
        workshopSlot: curr.workshopSlot || next.workshopSlot,
        workshops: curr.workshops || next.workshops,
        aldersgrupperItem: curr.aldersgrupperItem || next.aldersgrupperItem,
      });
      i++;
    } else if (titelErKunTid) {
      continue;
    } else {
      result.push(curr);
    }
  }
  return result;
}

// --- Program ansvar (hvem er ansvarlig for hvilket programpunkt) ---

const PROGRAM_ANSVAR_TABLE_CANDIDATES = [
  "Program ansvar",
  "Program Ansvar",
  "Programansvar",
  "Program ansvarlige",
];
let cachedProgramAnsvarTableId: string | null | undefined;

function normalizeTableLookupName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

async function resolveProgramAnsvarTableId(): Promise<string> {
  if (cachedProgramAnsvarTableId) return cachedProgramAnsvarTableId;
  cachedProgramAnsvarTableId = "program_ansvar";
  return "program_ansvar";
}

function formatProgramAnsvarAirtableError(error: unknown): Error {
  if (!(error instanceof Error)) {
    return new Error("Kunne ikke gemme ansvarlige i Airtable.");
  }
  const message = error.message;
  if (
    message.includes("403") ||
    message.includes("INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND") ||
    message.includes("NOT_FOUND")
  ) {
    return new Error(
      "Airtable-tabellen «Program ansvar» findes ikke, eller API-nøglen har ikke adgang. Opret tabellen med felterne Program nøgle, Dag, Tid, Titel, Admin email, Admin navn og Note, og giv token skriverettigheder."
    );
  }
  return error;
}

const PA_KEY_FIELDS = ["Program nøgle", "Program nogle", "ProgramKey", "programKey"];
const PA_DAG_FIELDS = ["Dag", "A Dag", "dag"];
const PA_TID_FIELDS = ["Tid", "A Tid", "tid"];
const PA_TITEL_FIELDS = ["Titel", "A Titel", "titel"];
const PA_EMAIL_FIELDS = ["Admin email", "Admin Email", "Email", "email"];
const PA_NAVN_FIELDS = ["Admin navn", "Admin Navn", "Navn", "navn"];
const PA_NOTE_FIELDS = ["Note", "Notat", "note"];
const PA_SORT_FIELDS = ["Rækkefølge", "Sort", "sort"];

export interface ProgramAnsvarligRecord {
  id: string;
  programKey: string;
  adminEmail: string;
  adminNavn: string;
  note: string;
  sortOrder: number;
}

export interface AdminBrugerOption {
  email: string;
  navn: string;
}

export async function getAdminBrugerOptions(): Promise<AdminBrugerOption[]> {
  const options: AdminBrugerOption[] = [];
  try {
    const records = await fetchTableRecords(TABLE_BRUGERE);
    for (const record of records) {
      if (!isAdminBrugerstatus(getFieldValue(record, BRUGERSTATUS_FIELDS))) continue;
      const email = getEmailFromRecord(record)?.trim().toLowerCase();
      const navn = getFieldValue(record, BRUGERE_NAVN_FIELDS)?.trim();
      if (!email || !navn) continue;
      options.push({ email, navn });
    }
  } catch {
    // Brugere table might not exist
  }
  return options.sort((a, b) => a.navn.localeCompare(b.navn, "da"));
}

export async function getProgramAnsvarligeRecords(): Promise<ProgramAnsvarligRecord[]> {
  try {
    const records = await fetchProgramAnsvarTableRecords();
    const result: ProgramAnsvarligRecord[] = [];

    for (const record of records) {
      const programKey = getFieldValue(record, PA_KEY_FIELDS)?.trim().toLowerCase();
      const adminEmail = getFieldValue(record, PA_EMAIL_FIELDS)?.trim().toLowerCase();
      const adminNavn = getFieldValue(record, PA_NAVN_FIELDS)?.trim();
      if (!programKey || !adminEmail || !adminNavn) continue;

      const sortRaw = getFieldValue(record, PA_SORT_FIELDS);
      const sortOrder = sortRaw ? parseInt(sortRaw, 10) : result.length;

      result.push({
        id: record.id,
        programKey,
        adminEmail,
        adminNavn,
        note: getFieldValue(record, PA_NOTE_FIELDS)?.trim() || "",
        sortOrder: Number.isFinite(sortOrder) ? sortOrder : 0,
      });
    }

    return result;
  } catch {
    return [];
  }
}

async function fetchProgramAnsvarTableRecords(): Promise<AirtableRecord[]> {
  const tableId = await resolveProgramAnsvarTableId();
  return fetchTableRecords(tableId);
}

async function getProgramAnsvarTableFieldNames(): Promise<Set<string>> {
  const tableId = await resolveProgramAnsvarTableId();
  const merged = new Set<string>();
  try {
    const schemaFields = await getTableFieldNames(tableId);
    schemaFields.forEach((name) => merged.add(name));
  } catch {
    // ignore
  }
  try {
    const records = await fetchProgramAnsvarTableRecords();
    for (const record of records) {
      for (const key of Object.keys(record.fields)) {
        merged.add(key);
      }
    }
  } catch {
    // ignore
  }
  return merged;
}

async function deleteProgramAnsvarRecordsByKey(programKey: string): Promise<void> {
  const tableId = await resolveProgramAnsvarTableId();
  const normalizedKey = programKey.trim().toLowerCase();
  const records = await fetchProgramAnsvarTableRecords();
  for (const record of records) {
    const key = getFieldValue(record, PA_KEY_FIELDS)?.trim().toLowerCase();
    if (key === normalizedKey) {
      await deleteAirtableRecord(tableId, record.id);
    }
  }
}

export async function replaceProgramAnsvarligeRecords(
  programKey: string,
  dag: string,
  tid: string | undefined,
  titel: string,
  ansvarlige: { adminEmail: string; adminNavn: string; note: string }[]
): Promise<void> {
  try {
    const tableId = await resolveProgramAnsvarTableId();
    const normalizedKey = programKey.trim().toLowerCase();
    await deleteProgramAnsvarRecordsByKey(normalizedKey);

    if (ansvarlige.length === 0) return;

    const fieldNames = await getProgramAnsvarTableFieldNames();
    const keyField = resolveFieldName(fieldNames, PA_KEY_FIELDS);
    const dagField = resolveFieldName(fieldNames, PA_DAG_FIELDS);
    const tidField = resolveFieldName(fieldNames, PA_TID_FIELDS);
    const titelField = resolveFieldName(fieldNames, PA_TITEL_FIELDS);
    const emailField = resolveFieldName(fieldNames, PA_EMAIL_FIELDS);
    const navnField = resolveFieldName(fieldNames, PA_NAVN_FIELDS);
    const noteField = resolveFieldName(fieldNames, PA_NOTE_FIELDS);
    const sortField = PA_SORT_FIELDS.find((name) => fieldNames.has(name));

    for (let index = 0; index < ansvarlige.length; index += 1) {
      const entry = ansvarlige[index];
      const adminEmail = entry.adminEmail.trim().toLowerCase();
      const adminNavn = entry.adminNavn.trim();
      if (!adminEmail || !adminNavn) continue;

      const payload: Record<string, unknown> = {
        [keyField]: normalizedKey,
        [dagField]: dag.trim(),
        [tidField]: tid?.trim() || "",
        [titelField]: titel.trim(),
        [emailField]: adminEmail,
        [navnField]: adminNavn,
        [noteField]: entry.note.trim(),
      };
      if (sortField) payload[sortField] = index;

      await createAirtableRecord(tableId, payload);
    }
  } catch (error) {
    throw formatProgramAnsvarAirtableError(error);
  }
}

// --- Aldersgrupper-tabel (selvstændig torsdagsaktivitet – ikke aftengrupper-tilmelding) ---
// Struktur: Rækker "Aktiviteter" og "Navne", kolonner = gruppenavne (fx "Gruppe 1: 3-5 år")

const ALDERSGRUPPER_ROW_LABEL_FIELDS = ["Aktiviteter", "Type", "Række", "Rad", "Row"];

async function fetchAldersgrupperRecords(): Promise<AirtableRecord[]> {
  for (const tableName of ALDERSGRUPPER_TABLE_NAMES) {
    try {
      const records = await fetchTableRecords(tableName);
      if (records.length > 0) return records;
    } catch {
      // Prøv næste tabelnavn
    }
  }
  return [];
}

export interface AldersgruppeDefinition {
  name: string;
  activities: string[];
  participantNamesRaw: string;
  ageMin: number | null;
  ageMax: number | null;
}

function readRecordField(record: AirtableRecord, fieldName: string): string | null {
  const value = record.fields[fieldName];
  if (value == null || value === "") return null;
  if (typeof value === "string") return value.trim() || null;
  if (Array.isArray(value) && value.length > 0) {
    return (typeof value[0] === "string" ? value[0] : String(value[0])).trim() || null;
  }
  return String(value).trim() || null;
}

function parseActivitiesText(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.includes("\n")) {
    return trimmed
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  }
  return [trimmed];
}

function normalizeGroupKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function groupSortKey(name: string): number {
  const match = name.match(/gruppe\s*(\d+)/i);
  return match ? parseInt(match[1], 10) : 999;
}

function parseGroupAgeRange(groupName: string): { min: number; max: number } | null {
  const rangeMatch = groupName.match(/(\d+)\s*[-–]\s*(\d+)/);
  if (rangeMatch) {
    return { min: parseInt(rangeMatch[1], 10), max: parseInt(rangeMatch[2], 10) };
  }
  const plusMatch = groupName.match(/(\d+)\s*\+/);
  if (plusMatch) {
    return { min: parseInt(plusMatch[1], 10), max: 99 };
  }
  return null;
}

function getMemberFirstName(navn: string): string {
  return navn.trim().split(/\s+/)[0]?.toLowerCase() || "";
}

function parseGroupParticipantNames(namesRaw: string): Map<string, number | null> {
  const participants = new Map<string, number | null>();
  let remaining = namesRaw;

  const withAgePattern = /\b([A-Za-zÀ-ÿæøåÆØÅ\-]+)\s*\((\d+)(?:\s*år)?\)/g;
  let ageMatch: RegExpExecArray | null;
  while ((ageMatch = withAgePattern.exec(namesRaw)) !== null) {
    participants.set(ageMatch[1].toLowerCase(), parseInt(ageMatch[2], 10));
    remaining = remaining.replace(ageMatch[0], " ");
  }

  for (const token of remaining.split(/\s+/)) {
    const name = token.replace(/[^A-Za-zÀ-ÿæøåÆØÅ\-]/g, "");
    if (name.length < 2) continue;
    const key = name.toLowerCase();
    if (!participants.has(key)) {
      participants.set(key, null);
    }
  }

  return participants;
}

function ageMatchesGroupRange(memberAge: number, group: AldersgruppeDefinition): boolean {
  if (group.ageMin === null || group.ageMax === null) return true;
  return memberAge >= group.ageMin && memberAge <= group.ageMax;
}

function memberMatchesAldersgruppe(member: FamilyMember, group: AldersgruppeDefinition): boolean {
  const firstName = getMemberFirstName(member.navn);
  if (!firstName) return false;

  const participants = parseGroupParticipantNames(group.participantNamesRaw);
  if (!participants.has(firstName)) return false;

  const inlineAge = participants.get(firstName);
  const memberAge = member.alder;

  if (inlineAge !== null && inlineAge !== undefined) {
    return memberAge === inlineAge;
  }

  if (memberAge !== null) {
    return ageMatchesGroupRange(memberAge, group);
  }

  return true;
}

function findAldersgruppeForMember(
  member: FamilyMember,
  groups: AldersgruppeDefinition[]
): AldersgruppeDefinition | undefined {
  const firstName = getMemberFirstName(member.navn);
  const candidates = groups.filter((group) => memberMatchesAldersgruppe(member, group));

  if (candidates.length === 0) return undefined;
  if (candidates.length === 1) return candidates[0];

  if (member.alder !== null) {
    const inlineMatches = candidates.filter((group) => {
      const inlineAge = parseGroupParticipantNames(group.participantNamesRaw).get(firstName);
      return inlineAge !== null && inlineAge !== undefined && inlineAge === member.alder;
    });
    if (inlineMatches.length === 1) return inlineMatches[0];

    const rangeMatches = candidates.filter((group) => ageMatchesGroupRange(member.alder!, group));
    if (rangeMatches.length === 1) return rangeMatches[0];
  }

  return undefined;
}

export function nameAppearsInGroupList(memberNavn: string, namesRaw: string): boolean {
  const target = memberNavn.trim().toLowerCase();
  const firstName = target.split(/\s+/)[0];
  if (!firstName) return false;

  const normalized = namesRaw.toLowerCase();
  const pattern = new RegExp(`(?:^|[\\s,(])${firstName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s|$|[,(])`, "i");
  return pattern.test(normalized);
}

export async function getAldersgrupperDefinitions(): Promise<AldersgruppeDefinition[]> {
  const records = await fetchAldersgrupperRecords();
  if (records.length === 0) return [];

  let aktiviteterRec: AirtableRecord | null = null;
  let navneRec: AirtableRecord | null = null;

  for (const rec of records) {
    const label = getFieldValue(rec, ALDERSGRUPPER_ROW_LABEL_FIELDS)?.trim().toLowerCase();
    if (label === "aktiviteter") aktiviteterRec = rec;
    if (label === "navne") navneRec = rec;
  }

  const sampleRec = aktiviteterRec || navneRec || records[0];
  const groupFieldNames = Object.keys(sampleRec.fields).filter(
    (field) => !ALDERSGRUPPER_ROW_LABEL_FIELDS.includes(field)
  );

  const groups: AldersgruppeDefinition[] = [];
  for (const fieldName of groupFieldNames) {
    const activitiesRaw = aktiviteterRec ? readRecordField(aktiviteterRec, fieldName) : null;
    const namesRaw = navneRec ? readRecordField(navneRec, fieldName) : null;
    if (!activitiesRaw && !namesRaw) continue;

    const range = parseGroupAgeRange(fieldName);
    groups.push({
      name: fieldName.trim(),
      activities: parseActivitiesText(activitiesRaw || ""),
      participantNamesRaw: namesRaw || "",
      ageMin: range?.min ?? null,
      ageMax: range?.max ?? null,
    });
  }

  return groups.sort((a, b) => groupSortKey(a.name) - groupSortKey(b.name));
}

export interface FamilyAldersgruppeBlock {
  gruppeNavn: string;
  børn: string[];
  aktiviteter: string[];
}

export function buildFamilyAldersgruppeBlocks(
  members: FamilyMember[],
  groups: AldersgruppeDefinition[]
): FamilyAldersgruppeBlock[] {
  const byGroup = new Map<string, { gruppeNavn: string; børn: string[]; aktiviteter: string[] }>();

  for (const member of members) {
    const type = member.type?.trim().toLowerCase() || "";
    if (type.includes("voksen") || type.includes("forældre")) continue;

    const matchedGroup = findAldersgruppeForMember(member, groups);

    if (!matchedGroup) continue;

    const key = normalizeGroupKey(matchedGroup.name);
    let block = byGroup.get(key);
    if (!block) {
      block = {
        gruppeNavn: matchedGroup.name,
        børn: [],
        aktiviteter: matchedGroup.activities,
      };
      byGroup.set(key, block);
    }
    if (!block.børn.includes(member.navn)) {
      block.børn.push(member.navn);
    }
  }

  return Array.from(byGroup.values()).sort(
    (a, b) => groupSortKey(a.gruppeNavn) - groupSortKey(b.gruppeNavn)
  );
}

export function parseActivityWithLocation(raw: string): { activity: string; lokation?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { activity: "" };

  const match = trimmed.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (match) {
    return {
      activity: match[1].replace(/:\s*$/, "").trim(),
      lokation: match[2].trim(),
    };
  }

  return { activity: trimmed.replace(/:\s*$/, "").trim() };
}

export interface AldersgruppeProgramLine {
  gruppeNavn: string;
  activity: string;
  lokation?: string;
}

export function buildAldersgruppeProgramLines(
  groups: AldersgruppeDefinition[]
): AldersgruppeProgramLine[] {
  return groups.map((group) => {
    const activityRaw = group.activities.join("\n").split("\n").map((line) => line.trim()).find(Boolean) || "";
    const { activity, lokation } = parseActivityWithLocation(activityRaw);
    return {
      gruppeNavn: group.name,
      activity,
      lokation,
    };
  });
}

export function formatAldersgruppeBeskrivelse(blocks: FamilyAldersgruppeBlock[]): string {
  return blocks
    .map((block) => {
      const lines = [
        `${block.gruppeNavn}: ${block.børn.join(", ")}`,
        "Aktiviteter:",
        ...block.aktiviteter,
        "",
      ];
      return lines.join("\n");
    })
    .join("\n")
    .trim();
}

// --- Mød os-tabel (navn/billede-overrides; fallback til statiske filer i public/) ---

const MOED_OS_SLUG_FIELDS = ["Slug", "slug"];
const MOED_OS_NAVN_FIELDS = ["Navn", "Name", "navn", "name"];
const MOED_OS_BILLEDE_FIELDS = ["Billede", "Photo", "Image", "billede"];
const MOED_OS_BILLEDE_URL_FIELDS = ["Billede URL", "Billede sti", "Image URL", "billedeUrl"];
const MOED_OS_EMAIL_FIELDS = ["Email", "A Email", "email"];
const MOED_OS_TITEL_FIELDS = ["Titel", "A Titel", "titel", "Title", "title", "Rolle", "role"];

const MOED_OS_SKJULT_FIELDS = ["Skjult", "Hidden", "skjult", "Slettet"];

export interface MoedOsAirtableOverride {
  slug: string;
  name: string;
  title: string | null;
  image: string;
  recordId: string;
  linkedEmail: string | null;
}

export interface MoedOsAirtableState {
  overrides: Map<string, MoedOsAirtableOverride>;
  hiddenSlugs: Set<string>;
  customPeople: MoedOsAirtableOverride[];
}

function isMoedOsRecordHidden(record: AirtableRecord): boolean {
  for (const fieldName of MOED_OS_SKJULT_FIELDS) {
    if (!(fieldName in record.fields)) continue;
    const value = record.fields[fieldName];
    if (value === true) return true;
    if (typeof value === "string") {
      const val = value.trim().toLowerCase();
      if (val === "true" || val === "1" || val === "ja" || val === "yes") return true;
    }
  }
  return false;
}

function getAttachmentUrl(record: AirtableRecord, fieldNames: string[]): string | null {
  for (const fieldName of fieldNames) {
    const value = record.fields[fieldName];
    if (!Array.isArray(value) || value.length === 0) continue;
    const first = value[0];
    if (typeof first === "object" && first !== null && "url" in first) {
      const url = (first as { url?: string }).url;
      if (url?.trim()) return url.trim();
    }
  }
  return null;
}

function slugFromMoedOsPersonName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/ø/g, "o")
    .replace(/æ/g, "ae")
    .replace(/å/g, "a")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function resolveMoedOsRecordSlug(record: AirtableRecord): string | null {
  const slugFromField = getFieldValue(record, MOED_OS_SLUG_FIELDS)?.trim().toLowerCase();
  if (slugFromField) return slugFromField;

  const name = getFieldValue(record, MOED_OS_NAVN_FIELDS);
  if (!name) return null;

  const derived = slugFromMoedOsPersonName(name);
  return derived || null;
}

function mergeMoedOsRecordData(
  existing: MoedOsAirtableOverride | undefined,
  incoming: MoedOsAirtableOverride
): MoedOsAirtableOverride {
  if (!existing) return incoming;

  const title = incoming.title?.trim() || existing.title?.trim() || null;
  const image = incoming.image?.trim() || existing.image?.trim() || "";
  const linkedEmail = incoming.linkedEmail?.trim() || existing.linkedEmail?.trim() || null;

  return {
    slug: incoming.slug,
    name: incoming.name || existing.name,
    title,
    image,
    recordId: incoming.title?.trim()
      ? incoming.recordId
      : existing.title?.trim()
        ? existing.recordId
        : incoming.recordId,
    linkedEmail,
  };
}

function getMoedOsRecordData(record: AirtableRecord, slug: string): MoedOsAirtableOverride {
  const name = getFieldValue(record, MOED_OS_NAVN_FIELDS);
  const imageFromTextRaw = getFieldValue(record, MOED_OS_BILLEDE_URL_FIELDS);
  const imageFromAttachment = getAttachmentUrl(record, MOED_OS_BILLEDE_FIELDS);
  let image = "";
  if (imageFromTextRaw?.trim()) {
    image = normalizeMoedOsStoredImage(imageFromTextRaw);
  }
  if (!image && imageFromAttachment) image = imageFromAttachment;
  return {
    slug,
    name: name || slug,
    title: getFieldValue(record, MOED_OS_TITEL_FIELDS),
    image,
    recordId: record.id,
    linkedEmail: getFieldValue(record, MOED_OS_EMAIL_FIELDS),
  };
}

async function fetchMoedOsTableRecords(): Promise<AirtableRecord[]> {
  return fetchTableRecords(TABLE_MOED_OS);
}

async function getMoedOsTableFieldNames(): Promise<Set<string>> {
  const merged = new Set<string>();

  try {
    const schemaFields = await getTableFieldNames(TABLE_MOED_OS);
    schemaFields.forEach((name) => merged.add(name));
  } catch {
    // Fortsæt til post-felter
  }

  try {
    const records = await fetchMoedOsTableRecords();
    for (const record of records) {
      for (const key of Object.keys(record.fields)) {
        merged.add(key);
      }
    }
  } catch {
    // ignore
  }

  return merged;
}

async function ensureMoedOsRecordSlug(recordId: string, slug: string): Promise<void> {
  const fieldNames = await getMoedOsTableFieldNames();
  const slugField = MOED_OS_SLUG_FIELDS.find((name) => fieldNames.has(name));
  if (!slugField) return;

  await updateAirtableRecord(TABLE_MOED_OS, recordId, {
    [slugField]: slug,
  });
}

export async function getMoedOsAirtableState(
  staticSlugs: ReadonlySet<string>
): Promise<MoedOsAirtableState> {
  const overrides = new Map<string, MoedOsAirtableOverride>();
  const hiddenSlugs = new Set<string>();
  const customPeople: MoedOsAirtableOverride[] = [];

  const staticNameToSlug = getStaticMoedOsNameToSlugMap();

  try {
    const records = await fetchMoedOsTableRecords();
    for (const record of records) {
      const slugFromField = getFieldValue(record, MOED_OS_SLUG_FIELDS)?.trim().toLowerCase();
      const slug = resolveMoedOsRecordSlug(record);
      if (!slug) continue;

      if (!slugFromField) {
        try {
          await ensureMoedOsRecordSlug(record.id, slug);
        } catch (error) {
          console.error("Kunne ikke gemme slug for Mød os-post:", error);
        }
      }

      if (isMoedOsRecordHidden(record)) {
        hiddenSlugs.add(slug);
        continue;
      }

      const data = getMoedOsRecordData(record, slug);
      const nameNorm = data.name.trim().toLowerCase().replace(/\s+/g, " ");
      const staticSlugForName = staticNameToSlug.get(nameNorm);
      const targetSlug = staticSlugs.has(slug)
        ? slug
        : staticSlugForName || slug;

      if (staticSlugs.has(targetSlug) || staticSlugForName) {
        overrides.set(
          targetSlug,
          mergeMoedOsRecordData(overrides.get(targetSlug), { ...data, slug: targetSlug })
        );
      } else if (data.name) {
        customPeople.push(data);
      }
    }
  } catch {
    // Tabellen findes måske ikke endnu
  }

  customPeople.sort((a, b) => a.name.localeCompare(b.name, "da"));
  return { overrides, hiddenSlugs, customPeople };
}

/** @deprecated Brug getMoedOsAirtableState */
export async function getMoedOsAirtableOverrides(): Promise<Map<string, MoedOsAirtableOverride>> {
  const staticSlugs = new Set<string>();
  const state = await getMoedOsAirtableState(staticSlugs);
  return state.overrides;
}

async function findMoedOsRecordIdsBySlug(
  slug: string,
  name?: string | null
): Promise<string[]> {
  try {
    const records = await fetchMoedOsTableRecords();
    const normalizedSlug = slug.trim().toLowerCase();
    const ids: string[] = [];
    const seen = new Set<string>();

    for (const record of records) {
      const slugFromField = getFieldValue(record, MOED_OS_SLUG_FIELDS)?.trim().toLowerCase();
      if (slugFromField === normalizedSlug && !seen.has(record.id)) {
        ids.push(record.id);
        seen.add(record.id);
      }
    }

    for (const record of records) {
      const recordSlug = resolveMoedOsRecordSlug(record);
      if (recordSlug === normalizedSlug && !seen.has(record.id)) {
        ids.push(record.id);
        seen.add(record.id);
      }
    }

    const normalizedName = name?.trim().toLowerCase();
    if (normalizedName) {
      for (const record of records) {
        const recordName = getFieldValue(record, MOED_OS_NAVN_FIELDS)?.trim().toLowerCase();
        if (recordName === normalizedName && !seen.has(record.id)) {
          ids.push(record.id);
          seen.add(record.id);
        }
      }
    }

    return ids;
  } catch {
    return [];
  }
}

async function findMoedOsRecordIdBySlug(
  slug: string,
  name?: string | null
): Promise<string | null> {
  const ids = await findMoedOsRecordIdsBySlug(slug, name);
  return ids[0] ?? null;
}

export async function upsertMoedOsAirtableRecord(
  slug: string,
  fields: {
    name?: string;
    title?: string | null;
    imageUrl?: string;
    blobPathname?: string;
    linkedEmail?: string | null;
    hidden?: boolean;
  }
): Promise<string> {
  const normalizedSlug = slug.trim().toLowerCase();
  const existingIds = await findMoedOsRecordIdsBySlug(normalizedSlug, fields.name);

  const fieldNames = await getMoedOsTableFieldNames();
  const slugField = resolveFieldName(fieldNames, MOED_OS_SLUG_FIELDS);
  const navnField = resolveFieldName(fieldNames, MOED_OS_NAVN_FIELDS);
  const billedeField = resolveFieldName(fieldNames, MOED_OS_BILLEDE_FIELDS);
  const emailField = resolveFieldName(fieldNames, MOED_OS_EMAIL_FIELDS);
  const skjultField = MOED_OS_SKJULT_FIELDS.find((name) => fieldNames.has(name));

  const payload: Record<string, unknown> = {
    [slugField]: normalizedSlug,
  };
  if (fields.name?.trim()) payload[navnField] = fields.name.trim();

  const titelField = resolveFieldName(fieldNames, MOED_OS_TITEL_FIELDS);
  if (fields.title !== undefined) {
    payload[titelField] = fields.title?.trim() || "";
  }

  const storedImageRef = fields.blobPathname?.trim() || fields.imageUrl?.trim();
  if (storedImageRef) {
    const urlFieldName = resolveFieldName(fieldNames, MOED_OS_BILLEDE_URL_FIELDS);
    payload[urlFieldName] = fields.blobPathname?.trim() || storedImageRef;
    if (fieldNames.has(billedeField) && fields.imageUrl?.trim()) {
      payload[billedeField] = [{ url: toAbsoluteMoedOsImageUrl(fields.imageUrl.trim()) }];
    }
  }

  if (fields.linkedEmail !== undefined) {
    payload[emailField] = fields.linkedEmail?.trim() || "";
  }
  if (skjultField) {
    if (fields.hidden !== undefined) {
      payload[skjultField] = fields.hidden;
    } else {
      payload[skjultField] = false;
    }
  }

  if (existingIds.length > 0) {
    for (const recordId of existingIds) {
      await updateAirtableRecord(TABLE_MOED_OS, recordId, payload);
    }
    return existingIds[0];
  }

  if (skjultField) {
    payload[skjultField] = fields.hidden ?? false;
  }

  const created = await createAirtableRecord(TABLE_MOED_OS, payload);
  return created.id;
}

export async function deleteMoedOsPerson(slug: string, isStaticPerson: boolean): Promise<void> {
  const normalizedSlug = slug.trim().toLowerCase();
  if (isStaticPerson) {
    await upsertMoedOsAirtableRecord(normalizedSlug, { hidden: true });
    return;
  }

  const recordId = await findMoedOsRecordIdBySlug(normalizedSlug);
  if (recordId) {
    await deleteAirtableRecord(TABLE_MOED_OS, recordId);
  }
}

const FORHAANDSTTILMELDING_EMAIL_FIELDS = ["Email", "email", "A Email"];
const FORHAANDSTTILMELDING_FAMILIE_FIELDS = ["Familie", "familie", "Family", "family"];
const FORHAANDSTTILMELDING_NAVN_FIELDS = ["Navn", "navn", "Name", "name"];
const FORHAANDSTTILMELDING_VOKSNE_FIELDS = [
  "Antal voksne ",
  "Antal voksne",
  "A Antal voksne",
  "# Antal voksne",
  "Voksne",
];
const FORHAANDSTTILMELDING_BORN_FIELDS = ["Antal børn", "A Antal børn", "# Antal børn", "Antal born", "Børn"];

async function getForhaandstilmeldingFieldNames(): Promise<Set<string>> {
  return getTableFieldNames(TABLE_FORHAANDSTTILMELDING);
}

function findRecordFieldKey(record: AirtableRecord, possibleNames: string[]): string | null {
  for (const name of possibleNames) {
    if (name in record.fields) return name;
  }
  const keys = Object.keys(record.fields);
  for (const name of possibleNames) {
    const normalized = name.trim().toLowerCase();
    const match = keys.find((key) => key.trim().toLowerCase() === normalized);
    if (match) return match;
  }
  return null;
}

function getForhaandstilmeldingFieldValue(record: AirtableRecord, possibleNames: string[]): string | null {
  const key = findRecordFieldKey(record, possibleNames);
  if (!key) return null;
  const value = record.fields[key];
  if (value == null || value === "") return null;
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number") return String(value);
  if (Array.isArray(value) && value.length > 0) {
    return (typeof value[0] === "string" ? value[0] : String(value[0])).trim() || null;
  }
  return String(value).trim() || null;
}

function resolveForhaandstilmeldingField(
  fieldNames: Set<string>,
  possibleNames: string[],
  label: string
): string {
  const resolved = resolveFieldName(fieldNames, possibleNames);
  if (fieldNames.size === 0) return resolved;

  if (fieldNames.has(resolved)) return resolved;

  const normalizedNames = new Map(
    Array.from(fieldNames).map((name) => [name.trim().toLowerCase(), name] as const)
  );
  for (const candidate of possibleNames) {
    const match = normalizedNames.get(candidate.trim().toLowerCase());
    if (match) return match;
  }

  throw new Error(
    `Airtable-feltet "${label}" findes ikke i tabellen Forhåndstilmelding. Opret feltet som "${possibleNames[0].trim()}".`
  );
}

function getForhaandstilmeldingEmail(record: AirtableRecord): string | null {
  return getFieldValue(record, FORHAANDSTTILMELDING_EMAIL_FIELDS);
}

function getForhaandstilmeldingDisplayName(record: AirtableRecord): string {
  return (
    getFieldValue(record, FORHAANDSTTILMELDING_FAMILIE_FIELDS) ||
    getFieldValue(record, FORHAANDSTTILMELDING_NAVN_FIELDS) ||
    getForhaandstilmeldingEmail(record) ||
    "Ukendt"
  );
}

export interface Forhaandstilmelding {
  id: string;
  email: string;
  navn: string;
  antalVoksne: number;
  antalBorn: number;
}

function parseCountField(value: string | null): number {
  if (!value?.trim()) return 0;
  const n = parseInt(value.replace(",", ".").trim(), 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function recordToForhaandstilmelding(record: AirtableRecord): Forhaandstilmelding | null {
  const email = getForhaandstilmeldingEmail(record)?.trim().toLowerCase();
  if (!email) return null;
  return {
    id: record.id,
    email,
    navn: getForhaandstilmeldingDisplayName(record),
    antalVoksne: parseCountField(
      getForhaandstilmeldingFieldValue(record, FORHAANDSTTILMELDING_VOKSNE_FIELDS)
    ),
    antalBorn: parseCountField(
      getForhaandstilmeldingFieldValue(record, FORHAANDSTTILMELDING_BORN_FIELDS)
    ),
  };
}

export async function getForhaandstilmeldingByEmail(email: string): Promise<Forhaandstilmelding | null> {
  const records = await fetchTableRecords(TABLE_FORHAANDSTTILMELDING);
  const normalized = email.trim().toLowerCase();
  for (const record of records) {
    const recEmail = getForhaandstilmeldingEmail(record)?.trim().toLowerCase();
    if (recEmail !== normalized) continue;
    return recordToForhaandstilmelding(record);
  }
  return null;
}

export async function getAllForhaandstilmeldinger(): Promise<Forhaandstilmelding[]> {
  const records = await fetchTableRecords(TABLE_FORHAANDSTTILMELDING);
  const result: Forhaandstilmelding[] = [];
  for (const record of records) {
    const entry = recordToForhaandstilmelding(record);
    if (entry && (entry.antalVoksne > 0 || entry.antalBorn > 0)) {
      result.push(entry);
    }
  }
  return result.sort((a, b) => a.navn.localeCompare(b.navn, "da"));
}

export async function upsertForhaandstilmelding(
  email: string,
  familie: string,
  antalVoksne: number,
  antalBorn: number
): Promise<Forhaandstilmelding> {
  const normalizedEmail = email.trim().toLowerCase();
  const displayName = familie.trim() || normalizedEmail;
  const existing = await getForhaandstilmeldingByEmail(normalizedEmail);
  const fieldNames = await getForhaandstilmeldingFieldNames();

  const emailField = resolveForhaandstilmeldingField(
    fieldNames,
    FORHAANDSTTILMELDING_EMAIL_FIELDS,
    "Email"
  );
  const familieField = resolveForhaandstilmeldingField(
    fieldNames,
    FORHAANDSTTILMELDING_FAMILIE_FIELDS,
    "Familie"
  );
  const navnField = resolveForhaandstilmeldingField(
    fieldNames,
    FORHAANDSTTILMELDING_NAVN_FIELDS,
    "Navn"
  );
  const voksneField = resolveForhaandstilmeldingField(
    fieldNames,
    FORHAANDSTTILMELDING_VOKSNE_FIELDS,
    "Antal voksne"
  );
  const bornField = resolveForhaandstilmeldingField(
    fieldNames,
    FORHAANDSTTILMELDING_BORN_FIELDS,
    "Antal børn"
  );

  const fields: Record<string, unknown> = {
    [emailField]: normalizedEmail,
    [familieField]: displayName,
    [navnField]: displayName,
    [voksneField]: antalVoksne,
    [bornField]: antalBorn,
  };

  if (existing) {
    await updateAirtableRecord(TABLE_FORHAANDSTTILMELDING, existing.id, fields);
    return { ...existing, navn: displayName, antalVoksne, antalBorn };
  }

  const created = await createAirtableRecord(TABLE_FORHAANDSTTILMELDING, fields);
  return {
    id: created.id,
    email: normalizedEmail,
    navn: displayName,
    antalVoksne,
    antalBorn,
  };
}
