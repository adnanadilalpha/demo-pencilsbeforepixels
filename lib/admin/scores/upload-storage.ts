import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

const BUCKET = "site-media";
const PREFIX = "score-uploads";

export type ScoreCsvUploadTarget = {
  bucket: string;
  path: string;
  token: string;
  signedUrl: string;
};

function sanitizeFileName(fileName: string): string {
  const trimmed = fileName.trim() || "scores.csv";
  return trimmed.replace(/[^a-zA-Z0-9._-]+/g, "-");
}

export function isScoreUploadPath(path: string): boolean {
  return path.startsWith(`${PREFIX}/`) && !path.includes("..");
}

export async function createScoreCsvUploadTarget(options: {
  userId: string;
  fileName: string;
}): Promise<ScoreCsvUploadTarget> {
  const supabase = createAdminClient();
  const path = `${PREFIX}/${options.userId}/${Date.now()}-${sanitizeFileName(options.fileName)}`;

  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUploadUrl(path, { upsert: true });

  if (error || !data) {
    throw new Error(error?.message ?? "Failed to create score upload URL.");
  }

  return {
    bucket: BUCKET,
    path: data.path,
    token: data.token,
    signedUrl: data.signedUrl,
  };
}

export async function readAndRemoveScoreCsv(path: string): Promise<string> {
  if (!isScoreUploadPath(path)) {
    throw new Error("Invalid score upload path.");
  }

  const supabase = createAdminClient();
  const { data, error } = await supabase.storage.from(BUCKET).download(path);

  if (error || !data) {
    throw new Error(error?.message ?? "Failed to download uploaded CSV.");
  }

  try {
    return await data.text();
  } finally {
    await supabase.storage.from(BUCKET).remove([path]);
  }
}
