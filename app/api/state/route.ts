import { NextResponse } from "next/server";
import { getRelationshipState } from "@/lib/relationship";
import { getLatestSessionSummary, getSessionSummary } from "@/lib/summary";
import { isUuid } from "@/lib/validation";

export async function GET(req: Request) {
  const sessionId = new URL(req.url).searchParams.get("sessionId");
  const [state, summary] = await Promise.all([
    getRelationshipState(),
    // Inspector tahu sesi yang sedang dibuka; ringkasannya harus
    // milik sesi itu, bukan sesi lain yang lebih baru beraktivitas.
    isUuid(sessionId)
      ? getSessionSummary(sessionId)
      : getLatestSessionSummary(),
  ]);
  return NextResponse.json({ ...state, summary });
}
