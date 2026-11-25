// Sends one attached file to the backend: the request's body is the file, its name in the query.
// Shared by an agent's chat (`/agents/{id}/files`) and a team's (`/teams/{id}/files`).

import type { FileRef } from "../agents/types";

export async function uploadFile(config: { url: string; token: string }, path: string, file: File): Promise<FileRef> {
  const r = await fetch(`${config.url}${path}?name=${encodeURIComponent(file.name)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.token}`, "Content-Type": file.type || "application/octet-stream" },
    body: file,
  });
  if (!r.ok) {
    let detail = "";
    try {
      const body = (await r.json()) as { detail?: unknown };
      if (typeof body?.detail === "string") detail = body.detail;
    } catch {
      // No body.
    }
    throw new Error(detail || (r.status === 413 ? "That file is too big." : "Could not attach the file."));
  }
  return (await r.json()) as FileRef;
}
