import { NextResponse } from "next/server";
import { uploadScoreCsv } from "@/lib/admin/scores/fetch";
import { parseScoreDataset } from "@/lib/admin/scores/types";
import { readAndRemoveScoreCsv } from "@/lib/admin/scores/upload-storage";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 300;
export const runtime = "nodejs";

async function requireAdminUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

export async function POST(request: Request) {
  const user = await requireAdminUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      dataset?: string;
      fileName?: string;
      storagePath?: string;
    };

    const dataset = parseScoreDataset(body.dataset);
    const fileName = body.fileName?.trim() ?? "";
    const storagePath = body.storagePath?.trim() ?? "";

    if (!fileName.toLowerCase().endsWith(".csv")) {
      return NextResponse.json(
        { error: "Upload must be a .csv file." },
        { status: 400 },
      );
    }

    if (!storagePath) {
      return NextResponse.json(
        { error: "Uploaded CSV path is required." },
        { status: 400 },
      );
    }

    const csvText = await readAndRemoveScoreCsv(storagePath);
    const result = await uploadScoreCsv({
      dataset,
      fileName,
      csvText,
      uploadedBy: user.id,
    });

    return NextResponse.json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to upload scores.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
