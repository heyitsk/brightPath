import type { AppError, FieldError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { parsePastDate } from "../reference/reference.schemas";

// Helpers shared by the staff-written pages (country pages, state counselling pages, guides).

export type MissingItem = { field: string; message: string };

/** Checks a page's source list: each source exists, no repeats, checked dates are real and not in the future. */
export async function checkSourceList(input: Array<{ sourceId: string; checkedAt: string }>, errors: FieldError[]) {
  const out: Array<{ sourceId: string; checkedAt: Date }> = [];
  const seen = new Set<string>();
  const found = new Set((await prisma.source.findMany({ where: { id: { in: input.map((s) => s.sourceId) } }, select: { id: true } })).map((s) => s.id));
  input.forEach((s, i) => {
    if (!found.has(s.sourceId)) errors.push({ path: `sources[${i}].sourceId`, message: "There is no source with this id." });
    if (seen.has(s.sourceId)) errors.push({ path: `sources[${i}].sourceId`, message: "This source is listed twice." });
    seen.add(s.sourceId);
    try { out.push({ sourceId: s.sourceId, checkedAt: parsePastDate(`sources[${i}].checkedAt`, s.checkedAt) }); } catch (e) { errors.push(...((e as AppError).fields ?? [])); }
  });
  return out;
}

/** A nullable past date input: undefined = unchanged, null = clear it. Problems go into `errors`. */
export function pastDateOrNull(path: string, value: string | null | undefined, errors: FieldError[]): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  try { return parsePastDate(path, value); } catch (e) { errors.push(...((e as AppError).fields ?? [])); return undefined; }
}

export const missingToFields = (missing: MissingItem[]) => missing.map((m) => ({ path: m.field, message: m.message }));
