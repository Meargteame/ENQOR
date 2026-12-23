"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOperator } from "@/lib/ops";
import { allLists, checkLists, dropList, getList, keepList, startList } from "@/lib/sales/lists";
import type { FormResult } from "../../actions";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const done = () => revalidatePath("/crm/find", "layout");

export async function startListAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const op = await requireOperator();
  const kind = str(fd, "kind");
  const r = await startList({ kind, word: kind === "word" ? str(fd, "word") || " " : "", place: str(fd, "place") }, op.email);
  done();
  return { ...r, at: Date.now() };
}

/** Called by the page every few seconds while a list is being made. */
export async function checkListsAction(): Promise<void> {
  await requireOperator();
  if (await checkLists(await allLists())) done();
}

export async function keepListAction(fd: FormData) {
  await requireOperator();
  const l = await keepList(str(fd, "id"));
  done();
  if (l) redirect(`/crm/find?list=${l.id}`);
}

export async function refreshListAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const op = await requireOperator();
  const l = await getList(str(fd, "id"));
  if (!l) return { ok: false, text: "That list is gone.", at: Date.now() };
  // A failed one is simply made again; a kept one stays usable until the new copy is accepted.
  const r = await startList({ kind: l.kind, word: l.word, place: l.place, replaces: l.status === "kept" ? l.id : l.replaces }, op.email);
  if (r.ok && l.status !== "kept") await dropList(l.id);
  done();
  return { ...r, at: Date.now() };
}

export async function dropListAction(fd: FormData) {
  await requireOperator();
  await dropList(str(fd, "id"));
  done();
}
