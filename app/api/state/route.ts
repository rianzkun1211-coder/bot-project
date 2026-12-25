import { NextResponse } from "next/server";
import { getRelationshipState } from "@/lib/relationship";
import { getLatestSessionSummary } from "@/lib/summary";

export async function GET() {
  const [state, summary] = await Promise.all([
    getRelationshipState(),
    getLatestSessionSummary(),
  ]);
  return NextResponse.json({ ...state, summary });
}
