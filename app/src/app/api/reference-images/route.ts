import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { v4 as uuid } from "uuid";

/**
 * Screenshots of a carousel to learn from, stored locally and served from
 * public/references.
 *
 * Deliberately not the same store as product images. A product image is the
 * thing being sold and is handed to the renderer as the item to reproduce; a
 * reference image is someone else's post, read for its structure and never
 * reproduced. Mixing them in one folder would be one careless array away from
 * rendering a competitor's slide as the product.
 *
 * This covers what scraping cannot reach: a private account, a saved post, a
 * Pinterest board, or a layout the operator mocked up themselves.
 */

const DIR = path.join(process.cwd(), "public", "references");
const MAX_BYTES = 8 * 1024 * 1024;

const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

function save(buffer: Buffer, contentType: string): string {
  const ext = EXT_BY_TYPE[contentType.split(";")[0].trim().toLowerCase()];
  if (!ext) throw new Error(`Unsupported image type: ${contentType}`);
  fs.mkdirSync(DIR, { recursive: true });
  const name = `${uuid().slice(0, 8)}.${ext}`;
  fs.writeFileSync(path.join(DIR, name), buffer);
  return `/references/${name}`;
}

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const files = form.getAll("files").filter((f): f is File => f instanceof File);
    if (!files.length) {
      return NextResponse.json({ error: "No files supplied" }, { status: 400 });
    }

    const images: string[] = [];
    const failed: string[] = [];
    for (const file of files) {
      if (file.size > MAX_BYTES) {
        failed.push(`${file.name} is over 8MB`);
        continue;
      }
      try {
        images.push(save(Buffer.from(await file.arrayBuffer()), file.type));
      } catch (err) {
        failed.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (!images.length) {
      return NextResponse.json({ error: failed.join("; ") }, { status: 422 });
    }
    return NextResponse.json({ images, failed });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const url = new URL(request.url).searchParams.get("url") ?? "";
  // Matched rather than sanitised: a path that is not one this route minted
  // is a bug or an attack, and either way must not reach unlink().
  const name = /^\/references\/([A-Za-z0-9-]{1,40}\.(?:jpg|png|webp|avif))$/.exec(url)?.[1];
  if (!name) return NextResponse.json({ error: "Not a reference image" }, { status: 400 });

  try {
    fs.unlinkSync(path.join(DIR, name));
  } catch {
    // Already gone is the desired state.
  }
  return NextResponse.json({ success: true });
}
