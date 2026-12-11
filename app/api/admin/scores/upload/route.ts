import { NextResponse } from "next/server";
import {
  beginScoreUpload,
  insertScoreUploadChunk,
  SCORE_UPLOAD_CHUNK_SIZE,
} from "@/lib/admin/scores/fetch";
import { parseScoreDataset, type ScoreUploadResult } from "@/lib/admin/scores/types";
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
      action?: "begin" | "chunk";
      dataset?: string;
      fileName?: string;
      schoolYears?: string[];
      rowCount?: number;
      batchId?: string;
      rows?: Record<string, unknown>[];
    };

    const dataset = parseScoreDataset(body.dataset);
    const action = body.action ?? "begin";

    if (action === "begin") {
      const fileName = body.fileName?.trim() ?? "";
      if (!fileName.toLowerCase().endsWith(".csv")) {
        return NextResponse.json(
          { error: "Upload must be a .csv file." },
          { status: 400 },
        );
      }

      const started = await beginScoreUpload({
        dataset,
        fileName,
        schoolYears: Array.isArray(body.schoolYears) ? body.schoolYears : [],
        rowCount: Number(body.rowCount ?? 0),
        uploadedBy: user.id,
      });

      const result: ScoreUploadResult = {
        batch: started.batch,
        insertedCount: 0,
        replacedCount: started.replacedCount,
        schoolYears: started.schoolYears,
      };

      return NextResponse.json(result);
    }

    if (action === "chunk") {
      const batchId = body.batchId?.trim() ?? "";
      if (!batchId) {
        return NextResponse.json(
          { error: "Upload batch id is required." },
          { status: 400 },
        );
      }

      if (!Array.isArray(body.rows) || body.rows.length === 0) {
        return NextResponse.json(
          { error: "Chunk rows are required." },
          { status: 400 },
        );
      }

      if (body.rows.length > SCORE_UPLOAD_CHUNK_SIZE) {
        return NextResponse.json(
          {
            error: `Chunk too large. Max ${SCORE_UPLOAD_CHUNK_SIZE} rows per request.`,
          },
          { status: 400 },
        );
      }

      const insertedCount = await insertScoreUploadChunk({
        dataset,
        batchId,
        rows: body.rows,
      });

      return NextResponse.json({ insertedCount });
    }

    return NextResponse.json({ error: "Unknown upload action." }, { status: 400 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to upload scores.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
