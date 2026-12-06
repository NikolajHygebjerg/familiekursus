import {
  deleteFamilyByLogin,
  getBrugerByLogin,
  getFamilyByLogin,
  getFamilyMemberRecordsByLogin,
  normalizeLoginName,
} from "@/lib/airtable";
import {
  applyAdminFamilyChanges,
  type AdminMemberPatch,
  type AdminNewMember,
} from "@/lib/admin-family-update";
import { isAppSuperAdmin } from "@/lib/super-admin";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function actorEmailFromRequest(request: Request): string | null {
  const { searchParams } = new URL(request.url);
  return searchParams.get("email")?.trim().toLowerCase() || null;
}

function forbidden() {
  return NextResponse.json({ error: "Kun super-admin har adgang" }, { status: 403 });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ login: string }> }
) {
  try {
    const email = actorEmailFromRequest(request);
    if (!email || !isAppSuperAdmin(email)) return forbidden();

    const { login: loginParam } = await params;
    const login = normalizeLoginName(decodeURIComponent(loginParam));
    const members = await getFamilyMemberRecordsByLogin(login);
    const bruger = await getBrugerByLogin(login);
    const familie = await getFamilyByLogin(login);

    return NextResponse.json({
      login,
      familie,
      members,
      bruger: bruger
        ? {
            recordId: bruger.recordId,
            workshopsTilmeldt: bruger.workshopsTilmeldt,
            isAdmin: bruger.isAdmin,
          }
        : null,
    });
  } catch (error) {
    console.error("Admin family GET fejl:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Ukendt fejl" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ login: string }> }
) {
  try {
    const body = await request.json();
    const email = (body.email as string | undefined)?.trim().toLowerCase();
    if (!email || !isAppSuperAdmin(email)) return forbidden();

    const { login: loginParam } = await params;
    const login = normalizeLoginName(decodeURIComponent(loginParam));

    const patches = Array.isArray(body.members) ? (body.members as AdminMemberPatch[]) : [];
    const newMembers = Array.isArray(body.newMembers) ? (body.newMembers as AdminNewMember[]) : [];
    const deleteRecordIds = Array.isArray(body.deleteRecordIds)
      ? (body.deleteRecordIds as string[]).filter((id) => typeof id === "string")
      : [];

    if (
      isAppSuperAdmin(login) &&
      (deleteRecordIds.length > 0 || patches.length > 0 || newMembers.length > 0)
    ) {
      return NextResponse.json(
        { error: "Super-admin-login kan ikke redigeres som familie her." },
        { status: 400 }
      );
    }

    const result = await applyAdminFamilyChanges(login, patches, newMembers, deleteRecordIds);
    const members = await getFamilyMemberRecordsByLogin(login);

    return NextResponse.json({ ok: true, ...result, members });
  } catch (error) {
    console.error("Admin family PATCH fejl:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Ukendt fejl" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ login: string }> }
) {
  try {
    const { searchParams } = new URL(request.url);
    const email = searchParams.get("email")?.trim().toLowerCase();
    if (!email || !isAppSuperAdmin(email)) return forbidden();

    const { login: loginParam } = await params;
    const login = normalizeLoginName(decodeURIComponent(loginParam));

    if (isAppSuperAdmin(login)) {
      return NextResponse.json(
        { error: "Kursusleder-kontoen kan ikke slettes her." },
        { status: 400 }
      );
    }

    const result = await deleteFamilyByLogin(login);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("Admin family DELETE fejl:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Ukendt fejl" },
      { status: 500 }
    );
  }
}