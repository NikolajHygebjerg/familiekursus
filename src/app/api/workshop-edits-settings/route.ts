import { getBrugerByEmail } from "@/lib/airtable";
import {
  getWorkshopEditsAllowedForKursister,
  setWorkshopEditsAllowedForKursister,
} from "@/lib/workshop-edits-settings";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const email = searchParams.get("email")?.trim().toLowerCase() || null;
    const editsAllowed = await getWorkshopEditsAllowedForKursister();

    let canManage = false;
    if (email) {
      const bruger = await getBrugerByEmail(email);
      canManage = Boolean(bruger?.isAdmin);
    }

    return NextResponse.json({ editsAllowed, canManage });
  } catch (error) {
    console.error("Workshop edits settings GET fejl:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Ukendt fejl" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const email = (body.email as string | undefined)?.trim().toLowerCase();
    if (!email) {
      return NextResponse.json({ error: "Login mangler" }, { status: 400 });
    }

    const bruger = await getBrugerByEmail(email);
    if (!bruger?.isAdmin) {
      return NextResponse.json(
        { error: "Kun administratorer kan ændre indstillingen" },
        { status: 403 }
      );
    }

    if (typeof body.editsAllowed !== "boolean") {
      return NextResponse.json({ error: "editsAllowed skal være true eller false" }, { status: 400 });
    }

    await setWorkshopEditsAllowedForKursister(body.editsAllowed);
    return NextResponse.json({ ok: true, editsAllowed: body.editsAllowed });
  } catch (error) {
    console.error("Workshop edits settings PATCH fejl:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Ukendt fejl" },
      { status: 500 }
    );
  }
}