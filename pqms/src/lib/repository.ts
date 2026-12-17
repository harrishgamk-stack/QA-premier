import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { Actor, Command, State } from "./model";
import { execute, visibleState } from "./engine";
import { seedState } from "./seed";
import { isOwnerDemoAccount } from "./owner-demo";
export const isLiveDeployment = process.env.NEXT_PUBLIC_PQMS_MODE === "live";
// This is changed once, before mounting the separately opened owner demo tab.
// The normal live tab has its own module instance and remains in live mode.
export let isLive = isLiveDeployment;
export async function enableOwnerDemo() {
  if (!isLiveDeployment) return;
  const { data, error } = await supabase().auth.getUser();
  if (error || !isOwnerDemoAccount(data.user?.email)) throw new Error("Sign in as harrish.g@pc.my to open this demonstration workspace.");
  isLive = false;
}
export const storageKey = "premier-pqms-demo-v1";
let client: SupabaseClient | null = null;
export function supabase() {
  if (!client) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
      key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key)
      throw new Error("Live mode needs the Supabase URL and publishable key.");
    client = createClient(url, key);
  }
  return client;
}
export function readDemo(): State {
  const raw = localStorage.getItem(storageKey);
  if (!raw) {
    const seeded = seedState();
    localStorage.setItem(storageKey, JSON.stringify(seeded));
    return seeded;
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(
      "Saved demo data could not be read. Back up this browser's site storage before clearing demo data to reset the workspace.",
    );
  }
}
export async function loadState(actor: Actor): Promise<State> {
  if (!isLive) return visibleState(readDemo(), actor);
  const { data, error } = await supabase().functions.invoke("pqms", {
    method: "GET",
  });
  if (error) throw new Error(await backendError(error));
  if (data?.error) throw new Error(data.error);
  return data.state;
}
export async function commit(
  actor: Actor,
  command: Command,
  expectedVersion: number,
): Promise<State> {
  if (!isLive) {
    const apply = () => {
      const state = readDemo();
      if (state.version !== expectedVersion)
        throw new Error(
          "Another tab changed this workspace. Refresh before trying again.",
        );
      const next = execute(state, actor, command);
      localStorage.setItem(storageKey, JSON.stringify(next));
      return visibleState(next, actor);
    };
    if (navigator.locks)
      return navigator.locks.request("pqms-demo-write", apply);
    return apply();
  }
  const { data, error } = await supabase().functions.invoke("pqms", {
    body: { command, expectedVersion },
  });
  if (error) throw new Error(data?.error || (await backendError(error)));
  if (data.error) throw new Error(data.error);
  return data.state;
}

export async function backendError(error: unknown): Promise<string> {
  if (
    error instanceof Error &&
    "context" in error &&
    error.context instanceof Response
  ) {
    try {
      const body = await error.context.clone().json();
      if (typeof body.error === "string") return body.error;
    } catch {}
  }
  return error instanceof Error
    ? error.message
    : "The backend operation could not be completed.";
}
async function fileDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open("premier-pqms-files", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("attachments");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
export async function saveFile(file: File, id: string, plant: string) {
  if (
    file.size > 10 * 1024 * 1024 ||
    !["application/pdf", "image/jpeg", "image/png"].includes(file.type)
  )
    throw new Error("Choose a PDF, JPEG or PNG up to 10 MB.");
  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const valid =
    file.type === "application/pdf"
      ? String.fromCharCode(...header.slice(0, 5)) === "%PDF-"
      : file.type === "image/png"
        ? header[0] === 137 &&
          header[1] === 80 &&
          header[2] === 78 &&
          header[3] === 71
        : header[0] === 255 && header[1] === 216 && header[2] === 255;
  if (!valid)
    throw new Error("File content does not match the declared PDF/image type.");
  const path = `${plant === "Plant A" ? "A" : "C"}/${id}`;
  if (isLive) {
    const { error } = await supabase()
      .storage.from("qa-documents")
      .upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw error;
  } else {
    const db = await fileDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("attachments", "readwrite");
      tx.objectStore("attachments").put(file, path);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    });
  }
  return path;
}
export async function openFile(path: string) {
  let url: string;
  if (isLive) {
    const { data, error } = await supabase()
      .storage.from("qa-documents")
      .createSignedUrl(path, 60);
    if (error) throw error;
    url = data.signedUrl;
  } else {
    const db = await fileDb();
    const blob = await new Promise<Blob>((resolve, reject) => {
      const r = db
        .transaction("attachments")
        .objectStore("attachments")
        .get(path);
      r.onsuccess = () => {
        db.close();
        r.result
          ? resolve(r.result)
          : reject(
              new Error(
                "File is only available in the browser where it was uploaded.",
              ),
            );
      };
      r.onerror = () => reject(r.error);
    });
    url = URL.createObjectURL(blob);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  window.open(url, "_blank", "noopener,noreferrer");
}
