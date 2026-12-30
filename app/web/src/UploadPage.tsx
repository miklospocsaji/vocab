import { UPLOAD_MAX_BYTES, UPLOAD_MESSAGES, type UploadResponse } from "@vocab/contracts";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { uploadVocab } from "./api.ts";
import { trajectoryPath, useTrajectoryPage } from "./trajectory.ts";
import "./UploadPage.css";

type UploadState =
  | { kind: "idle" }
  | { kind: "uploading" }
  | { kind: "failed"; message: string }
  | { kind: "done"; result: UploadResponse };

const IDLE: UploadState = { kind: "idle" };

export function uploadResultText(r: UploadResponse): string[] {
  if (r.booksAdded === 0 && r.wordsAdded === 0 && r.lookupsAdded === 0 && r.lookupsSkipped === 0) {
    return ["Nothing new in this file."];
  }
  const lines = [`Added ${String(r.booksAdded)} books, ${String(r.wordsAdded)} words and ${String(r.lookupsAdded)} lookups.`];
  if (r.lookupsSkipped > 0) lines.push(`Skipped ${String(r.lookupsSkipped)} lookups from books in other languages.`);
  return lines;
}

/** A trajectory's Upload page: how to get the file from a Kindle, the upload and its result. */
export function UploadPage(): ReactNode {
  const auth = useAuth();
  const { detail, reload } = useTrajectoryPage();
  const trajectoryId = detail.trajectory.id;
  const [file, setFile] = useState<File | undefined>(undefined);
  const [state, setState] = useState<UploadState>(IDLE);

  const send = async (): Promise<void> => {
    if (file === undefined) return;
    if (file.size > UPLOAD_MAX_BYTES) {
      setState({ kind: "failed", message: UPLOAD_MESSAGES.tooLarge });
      return;
    }
    setState({ kind: "uploading" });
    let next = IDLE;
    try {
      const token = await auth.getAccessToken();
      if (token === null) return;
      const result = await uploadVocab(token, trajectoryId, file);
      next = result.ok ? { kind: "done", result: result.value } : { kind: "failed", message: result.message };
      // Reads the totals again, also when the file added nothing.
      if (result.ok) reload();
    } finally {
      setState(next);
    }
  };

  return (
    <div className="two">
      <div className="stack">
        <h2>Upload from your Kindle</h2>
        <ol className="stack upload-steps">
          <li>Connect the Kindle to your computer by USB.</li>
          <li>Choose vocab.db in its system/vocabulary folder. It can be up to 4 MB.</li>
          <li>Only new words are added, so you can upload the same file again.</li>
        </ol>
      </div>
      <div className="sheet">
        <label className="field">
          Kindle vocab.db
          <input
            className="upload-file"
            type="file"
            onChange={(e) => {
              setFile(e.target.files?.[0]);
              // An upload that is still running goes on, and keeps "Upload" disabled.
              setState((current) => (current.kind === "uploading" ? current : IDLE));
            }}
          />
        </label>
        <div className="row">
          <button
            type="button"
            className="btn main"
            disabled={file === undefined || state.kind === "uploading"}
            onClick={() => void send()}
          >
            Upload
          </button>
        </div>
        {state.kind === "uploading" && <p role="status">Uploading…</p>}
        {state.kind === "failed" && (
          <p className="msg bad" role="alert">
            {state.message}
          </p>
        )}
        {state.kind === "done" && (
          <>
            <div className="msg" role="status">
              {uploadResultText(state.result).map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
            <div className="row">
              <Link className="btn" to={trajectoryPath(trajectoryId, "words")}>
                See the words
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
