import { NextResponse } from "next/server";
import { shipmentAdministrator } from "@/lib/np-waybill-admin";
import { saveShipmentPreference } from "@/lib/np-origin-settings";

export async function POST(request: Request) {
  const administrator = await shipmentAdministrator(request);
  if (typeof administrator !== "string") return administrator;
  const success = await saveShipmentPreference(await request.json().catch(() => null));
  return NextResponse.json({ success }, { status: success ? 200 : 400 });
}
