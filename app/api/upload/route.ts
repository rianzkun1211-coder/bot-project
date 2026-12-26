import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  CHAT_IMAGES_BUCKET,
  encodeStoragePath,
  getSupabaseStorageConfig,
  signStoragePath,
} from "@/lib/storage";
import {
  isUuid,
  MAX_IMAGE_DATA_URL_CHARS,
} from "@/lib/validation";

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
    const cfg = getSupabaseStorageConfig();
    if (!cfg) {
      return NextResponse.json(
        { error: "Konfigurasi Supabase Storage belum lengkap." },
        { status: 500 }
      );
    }

    const { sessionId, imageData } = await req.json();
    if (!isUuid(sessionId) || typeof imageData !== "string") {
      return NextResponse.json(
        { error: "sessionId dan imageData wajib diisi." },
        { status: 400 }
      );
    }

    if (imageData.length > MAX_IMAGE_DATA_URL_CHARS) {
      return NextResponse.json(
        { error: "Gambar terlalu besar." },
        { status: 413 }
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
      `${cfg.url}/storage/v1/object/${CHAT_IMAGES_BUCKET}/${encodeStoragePath(storagePath)}`,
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

    const signedUrl = await signStoragePath(storagePath);

    return NextResponse.json({ storagePath, signedUrl });
  } catch (error) {
    console.error("Upload API error:", error);
    return NextResponse.json({ error: "Terjadi kesalahan saat upload." }, { status: 500 });
  }
  }
