"use client";

import { useEffect, useRef, useState } from "react";
import { FileUp, Loader2, X } from "lucide-react";
import { ScoresTabBar } from "@/components/admin/scores/ScoresTabBar";
import {
  getExpectedCsvHeaders,
  parseScoreCsv,
} from "@/lib/admin/scores/csv";
import type { ScoreDataset, ScoreUploadResult } from "@/lib/admin/scores/types";
import { cn } from "@/lib/utils";

type ScoresUploadModalProps = {
  open: boolean;
  initialDataset: ScoreDataset;
  onClose: () => void;
  onUploaded: (result: ScoreUploadResult) => void;
};

const CLIENT_CHUNK_SIZE = 2000;
const UPLOAD_CONCURRENCY = 6;

async function readApiJson<T extends { error?: string }>(
  response: Response,
): Promise<T> {
  const text = await response.text();

  try {
    return JSON.parse(text) as T;
  } catch {
    if (
      response.status === 413 ||
      /request entity too large/i.test(text) ||
      /payload too large/i.test(text)
    ) {
      throw new Error(
        "Upload chunk was too large for the server. Try again with a smaller file or contact support.",
      );
    }

    const snippet = text.replace(/\s+/g, " ").trim().slice(0, 160);
    throw new Error(
      snippet
        ? `Upload failed (${response.status}): ${snippet}`
        : `Upload failed (${response.status}).`,
    );
  }
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
  onProgress?: (completed: number, total: number) => void,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  let completed = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index], index);
      completed += 1;
      onProgress?.(completed, items.length);
    }
  }

  const pool = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => runWorker(),
  );
  await Promise.all(pool);
  return results;
}

export function ScoresUploadModal({
  open,
  initialDataset,
  onClose,
  onUploaded,
}: ScoresUploadModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dataset, setDataset] = useState<ScoreDataset>(initialDataset);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDataset(initialDataset);
    setFile(null);
    setError(null);
    setProgress(null);
  }, [initialDataset, open]);

  if (!open) return null;

  const expectedHeaders = getExpectedCsvHeaders(dataset).join(", ");

  const handleUpload = async () => {
    if (!file) {
      setError("Choose a CSV file to upload.");
      return;
    }

    if (!file.name.toLowerCase().endsWith(".csv")) {
      setError("Upload must be a .csv file.");
      return;
    }

    setUploading(true);
    setError(null);
    setProgress("Parsing CSV…");

    try {
      const csvText = await file.text();
      const { rows, schoolYears } = parseScoreCsv(dataset, csvText);

      if (rows.length === 0) {
        throw new Error("CSV file contains no data rows.");
      }

      setProgress("Preparing replace…");

      const beginResponse = await fetch("/api/admin/scores/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "begin",
          dataset,
          fileName: file.name,
          schoolYears,
          rowCount: rows.length,
        }),
      });

      const beginBody = await readApiJson<ScoreUploadResult & { error?: string }>(
        beginResponse,
      );

      if (!beginResponse.ok) {
        throw new Error(beginBody.error ?? "Failed to start upload.");
      }

      const chunks: Record<string, unknown>[][] = [];
      for (let index = 0; index < rows.length; index += CLIENT_CHUNK_SIZE) {
        chunks.push(rows.slice(index, index + CLIENT_CHUNK_SIZE));
      }

      setProgress(`Uploading 0/${chunks.length} batches…`);

      const chunkCounts = await mapPool(
        chunks,
        UPLOAD_CONCURRENCY,
        async (chunk, chunkIndex) => {
          const chunkResponse = await fetch("/api/admin/scores/upload", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "chunk",
              dataset,
              batchId: beginBody.batch.id,
              rows: chunk,
            }),
          });

          const chunkBody = await readApiJson<{
            insertedCount?: number;
            error?: string;
          }>(chunkResponse);

          if (!chunkResponse.ok) {
            throw new Error(
              chunkBody.error ??
                `Failed while uploading batch ${chunkIndex + 1} of ${chunks.length}.`,
            );
          }

          return chunkBody.insertedCount ?? chunk.length;
        },
        (completed, total) => {
          setProgress(`Uploading ${completed}/${total} batches…`);
        },
      );

      const insertedCount = chunkCounts.reduce((sum, count) => sum + count, 0);

      onUploaded({
        ...beginBody,
        insertedCount,
      });
      setFile(null);
      onClose();
    } catch (uploadError) {
      setError(
        uploadError instanceof Error ? uploadError.message : "Upload failed.",
      );
    } finally {
      setUploading(false);
      setProgress(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-900/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="scores-upload-title"
        className="w-full max-w-2xl rounded-[18px] border border-navy-800/10 bg-paper-50 shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-navy-800/8 px-6 py-5">
          <div>
            <h2 id="scores-upload-title" className="text-lg font-semibold text-navy-800">
              Upload score data
            </h2>
            <p className="mt-1 text-sm text-body-muted">
              Replace school-year rows in Supabase with a new CSV batch.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-body-muted transition-colors hover:bg-white hover:text-navy-800"
            aria-label="Close upload dialog"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="space-y-5 px-6 py-5">
          <ScoresTabBar
            active={dataset}
            onChange={(nextDataset) => {
              setDataset(nextDataset);
              setFile(null);
              setError(null);
            }}
          />

          <div
            className={cn(
              "rounded-[14px] border border-dashed px-5 py-8 text-center transition-colors",
              file
                ? "border-emerald-500/30 bg-emerald-500/5"
                : "border-navy-800/15 bg-white",
            )}
          >
            <FileUp className="mx-auto size-8 text-body-muted" />
            <p className="mt-3 text-sm font-medium text-navy-800">
              {file ? file.name : "Drop a CSV file here or browse"}
            </p>
            <p className="mt-1 text-xs text-body-muted">
              Large files are parsed in the browser and uploaded in parallel batches.
            </p>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="mt-4 rounded-[10px] border border-navy-800/10 bg-white px-4 py-2 text-sm font-medium text-navy-800 transition-colors hover:bg-paper-100"
            >
              Choose CSV
            </button>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(event) => {
                const nextFile = event.target.files?.[0] ?? null;
                setFile(nextFile);
                setError(null);
              }}
            />
          </div>

          <div className="rounded-[12px] bg-white px-4 py-3 text-xs text-body-muted">
            <p className="font-medium text-navy-800">Expected columns</p>
            <p className="mt-1 break-all font-mono leading-relaxed">{expectedHeaders}</p>
          </div>

          {progress ? (
            <p className="rounded-[10px] bg-navy-800/5 px-4 py-3 text-sm text-navy-800">
              {progress}
            </p>
          ) : null}

          {error ? (
            <p className="rounded-[10px] bg-red-500/10 px-4 py-3 text-sm text-red-700">
              {error}
            </p>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-navy-800/8 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={uploading}
            className="rounded-[10px] px-4 py-2 text-sm font-medium text-body-muted transition-colors hover:text-navy-800 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleUpload()}
            disabled={uploading || !file}
            className="inline-flex items-center gap-2 rounded-[10px] bg-navy-800 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-navy-700 disabled:opacity-50"
          >
            {uploading ? <Loader2 className="size-4 animate-spin" /> : null}
            {uploading ? "Uploading…" : "Upload CSV"}
          </button>
        </div>
      </div>
    </div>
  );
}
