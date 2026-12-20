import { NextResponse } from "next/server";
import { getRelationshipState } from "@/lib/relationship";

export async function GET() {
  const state = await getRelationshipState();
  return NextResponse.json(state);
}
