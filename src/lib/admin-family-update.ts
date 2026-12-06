import {
  createAirtableRecord,
  deleteAirtableRecord,
  getFamilyMemberRecordsByLogin,
  getParticipantFieldResolvers,
  getYearTableId,
  hasWorkshopRegistration,
  markBrugerWorkshopsTilmeldt,
  normalizeLoginName,
  updateAirtableRecord,
  type WorkshopSlotKey,
} from "@/lib/airtable";
import { getKursusYear } from "@/lib/kursus-year";

export type AdminMemberPatch = {
  recordId: string;
  navn?: string;
  alder?: number | null;
  type?: string | null;
  workshop1?: string | null;
  workshop2?: string | null;
  workshop3?: string | null;
  workshop4?: string | null;
  voksen?: string | null;
  ledsager1?: string | null;
  ledsager2?: string | null;
  ledsager3?: string | null;
  ledsager4?: string | null;
};

export type AdminNewMember = {
  navn: string;
  alder: number;
};

const WORKSHOP_SLOTS: WorkshopSlotKey[] = [
  "workshop1",
  "workshop2",
  "workshop3",
  "workshop4",
  "voksen",
];

function fieldValue(value: string | null | undefined): string {
  return value?.trim() ?? "";
}

export async function applyAdminFamilyChanges(
  login: string,
  patches: AdminMemberPatch[],
  newMembers: AdminNewMember[],
  deleteRecordIds: string[]
): Promise<{ updated: number; created: number; deleted: number }> {
  const normalized = normalizeLoginName(login);
  const tableId = getYearTableId(getKursusYear());
  const resolvers = await getParticipantFieldResolvers(tableId);
  const existing = await getFamilyMemberRecordsByLogin(normalized);
  const existingIds = new Set(existing.map((m) => m.recordId));
  const deletedSet = new Set(deleteRecordIds);

  let deleted = 0;
  for (const id of deleteRecordIds) {
    if (!existingIds.has(id)) continue;
    await deleteAirtableRecord(tableId, id);
    deleted += 1;
  }

  let updated = 0;
  for (const patch of patches) {
    if (!existingIds.has(patch.recordId) || deletedSet.has(patch.recordId)) continue;

    const fields: Record<string, string | number> = {};
    if (patch.navn?.trim()) {
      fields[resolvers.navn] = patch.navn.trim();
    }
    if (patch.alder !== undefined && patch.alder !== null) {
      fields[resolvers.alder] = patch.alder;
      if (!patch.type?.trim()) {
        fields[resolvers.barnVoksen] = patch.alder >= 18 ? "Voksen" : "Barn";
      }
    }
    if (patch.type?.trim()) {
      fields[resolvers.barnVoksen] = patch.type.trim();
    }

    for (const slot of WORKSHOP_SLOTS) {
      if (patch[slot] !== undefined) {
        const fieldKey = resolvers.workshop[slot];
        if (fieldKey) fields[fieldKey] = fieldValue(patch[slot]);
      }
    }

    const ledsagerKeys = ["ledsager1", "ledsager2", "ledsager3", "ledsager4"] as const;
    const ledsagerSlots = ["workshop1", "workshop2", "workshop3", "workshop4"] as const;
    for (let i = 0; i < ledsagerKeys.length; i++) {
      const lk = ledsagerKeys[i];
      if (patch[lk] === undefined) continue;
      const fieldKey = resolvers.ledsager[ledsagerSlots[i]];
      if (fieldKey) fields[fieldKey] = fieldValue(patch[lk]);
    }

    if (Object.keys(fields).length > 0) {
      await updateAirtableRecord(tableId, patch.recordId, fields);
      updated += 1;
    }
  }

  let created = 0;
  for (const m of newMembers) {
    const navn = m.navn.trim();
    if (!navn) continue;
    const alder = m.alder;
    const type = alder >= 18 ? "Voksen" : "Barn";
    await createAirtableRecord(tableId, {
      [resolvers.brugernavn]: normalized,
      [resolvers.email]: normalized,
      [resolvers.familie]: normalized,
      [resolvers.navn]: navn,
      [resolvers.alder]: alder,
      [resolvers.barnVoksen]: type,
    });
    created += 1;
  }

  const year = getKursusYear();
  if (await hasWorkshopRegistration(normalized, year)) {
    await markBrugerWorkshopsTilmeldt(normalized);
  }

  return { updated, created, deleted };
}