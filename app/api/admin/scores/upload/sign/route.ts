import { NextResponse } from "next/server";
import { createScoreCsvUploadTarget } from "@/lib/admin/scores/upload-storage";
import { createClient } from "@/lib/supabase/server";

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
    const body = (await request.json()) as { fileName?: string };
    const fileName = body.fileName?.trim() ?? "";

    if (!fileName.toLowerCase().endsWith(".csv")) {
      return NextResponse.json(
        { error: "Upload must be a .csv file." },
        { status: 400 },
      );
    }

    const target = await createScoreCsvUploadTarget({
      userId: user.id,
      fileName,
    });

    return NextResponse.json(target);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to prepare score upload.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
