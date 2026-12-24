import crypto from "node:crypto";
import { NextResponse } from "next/server";

const BUCKET = "chat-images";

function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return { url: url.replace(/\/$/, ""), serviceKey };
}

function parseBase64Image(dataUrl: string): { mimeType: string; buffer: Buffer } | null {
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i);
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.length === 0 || buffer.length > 6 * 1024 * 1024) return null;
  return { mimeType, buffer };
}

export async function POST(req: Request) {
  try {
    const cfg = getSupabaseConfig();
    if (!cfg) {
      return NextResponse.json(
        { error: "Konfigurasi Supabase Storage belum lengkap." },
        { status: 500 }
      );
    }

    const { sessionId, imageData } = await req.json();
    if (!sessionId || typeof imageData !== "string") {
      return NextResponse.json(
        { error: "sessionId dan imageData wajib diisi." },
        { status: 400 }
      );
    }

    const parsed = parseBase64Image(imageData);
    if (!parsed) {
      return NextResponse.json(
        { error: "Format gambar tidak didukung atau melebihi batas ukuran." },
        { status: 400 }
      );
    }

    const ext = parsed.mimeType === "image/png" ? "png" : parsed.mimeType === "image/webp" ? "webp" : "jpg";
    const storagePath = `${sessionId}/${Date.now()}-${crypto.randomUUID()}.${ext}`;

    const uploadRes = await fetch(
      `${cfg.url}/storage/v1/object/${BUCKET}/${storagePath}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.serviceKey}`,
          apikey: cfg.serviceKey,
          "Content-Type": parsed.mimeType,
          "x-upsert": "false",
        },
        body: new Uint8Array(parsed.buffer),
      }
    );

    if (!uploadRes.ok) {
      const errText = await uploadRes.text();
      console.error("Supabase upload error:", errText);
      return NextResponse.json(
        { error: "Gagal mengunggah foto ke storage." },
        { status: 502 }
      );
    }

    const signRes = await fetch(
      `${cfg.url}/storage/v1/object/sign/${BUCKET}/${storagePath}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.serviceKey}`,
          apikey: cfg.serviceKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ expiresIn: 60 * 60 * 24 * 7 }), // 7 hari
      }
    );

    let signedUrl: string | null = null;
    if (signRes.ok) {
      const signData = await signRes.json().catch(() => null);
      if (signData?.signedURL) {
        signedUrl = signData.signedURL.startsWith("http")
          ? signData.signedURL
          : `${cfg.url}/storage/v1${signData.signedURL}`;
      }
    }

    return NextResponse.json({ storagePath, signedUrl });
  } catch (error) {
    console.error("Upload API error:", error);
    return NextResponse.json({ error: "Terjadi kesalahan saat upload." }, { status: 500 });
  }
  }
