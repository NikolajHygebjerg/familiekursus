import { listAdminFamilySummaries } from "@/lib/airtable";
import { getKursusYear } from "@/lib/kursus-year";
import { isAppSuperAdmin } from "@/lib/super-admin";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const email = searchParams.get("email")?.trim().toLowerCase() || null;
    if (!email || !isAppSuperAdmin(email)) {
      return NextResponse.json({ error: "Kun super-admin har adgang" }, { status: 403 });
    }

    const families = await listAdminFamilySummaries();
    return NextResponse.json({ families, kursusYear: getKursusYear() });
  } catch (error) {
    console.error("Admin families GET fejl:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Ukendt fejl" },
      { status: 500 }
    );
  }
}