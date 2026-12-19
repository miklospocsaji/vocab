import { UPLOAD_MAX_BYTES, UPLOAD_MESSAGES, type UploadResponse } from "@vocab/contracts";
import { useState } from "react";
import { useAuth } from "./AuthProvider.tsx";
import { uploadVocab } from "./api.ts";

const control = { maxWidth: "100%", boxSizing: "border-box" } as const;
const wrap = { overflowWrap: "anywhere" } as const;

export function uploadResultText(r: UploadResponse): string[] {
  if (r.booksAdded === 0 && r.wordsAdded === 0 && r.lookupsAdded === 0 && r.lookupsSkipped === 0) {
    return ["Nothing new in this file."];
  }
  const lines = [`Added ${String(r.booksAdded)} books, ${String(r.wordsAdded)} words and ${String(r.lookupsAdded)} lookups.`];
  if (r.lookupsSkipped > 0) lines.push(`Skipped ${String(r.lookupsSkipped)} lookups from books in other languages.`);
  return lines;
}

export function Upload(props: { trajectoryId: string; onUploaded?: (result: UploadResponse) => void }) {
  const auth = useAuth();
  const [file, setFile] = useState<File | undefined>(undefined);
  const [uploading, setUploading] = useState(false);
  const [messages, setMessages] = useState<string[]>([]);
  const [isError, setIsError] = useState(false);

  async function send() {
    if (file === undefined) return;
    if (file.size > UPLOAD_MAX_BYTES) {
      setIsError(true);
      setMessages([UPLOAD_MESSAGES.tooLarge]);
      return;
    }
    setMessages([]);
    setUploading(true);
    try {
      const token = await auth.getAccessToken();
      if (token === null) return;
      const result = await uploadVocab(token, props.trajectoryId, file);
      setIsError(!result.ok);
      setMessages(result.ok ? uploadResultText(result.value) : [result.message]);
      if (result.ok) props.onUploaded?.(result.value);
    } finally {
      setUploading(false);
    }
  }

  return (
    <div>
      <label>
        Kindle vocab.db{" "}
        <input
          type="file"
          style={control}
          onChange={(e) => {
            setFile(e.target.files?.[0]);
            setMessages([]);
            setIsError(false);
          }}
        />
      </label>{" "}
      <button type="button" style={{ ...control, minHeight: 44 }} disabled={file === undefined || uploading} onClick={() => void send()}>
        Upload
      </button>
      {uploading && <p style={wrap}>Uploading…</p>}
      {messages.map((m) => (
        <p key={m} role={isError ? "alert" : "status"} style={wrap}>
          {m}
        </p>
      ))}
    </div>
  );
}
