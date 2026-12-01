import type { FieldError } from "./errors";

// Long text written by staff is Markdown (owner's choice, history.md D-219). The frontend renders it with HTML switched off;
// refusing tags here as well means a misconfigured renderer can never show staff-typed HTML.

const HTML_TAG = /<\/?[a-zA-Z!][^>]*>/;

/** Field problems for one Markdown value: too long, or contains an HTML tag. Empty and null are fine (requiredness is checked elsewhere). */
export function markdownProblems(path: string, value: string | null | undefined, max: number): FieldError[] {
  if (value == null) return [];
  const out: FieldError[] = [];
  if (value.length > max) out.push({ path, message: `Keep this under ${max.toLocaleString("en-IN")} characters (it has ${value.length.toLocaleString("en-IN")}).` });
  const tag = value.match(HTML_TAG);
  if (tag) out.push({ path, message: `HTML is not allowed (found "${tag[0].slice(0, 40)}"). Use Markdown instead: **bold**, - lists, [link text](https://...).` });
  return out;
}

/** Trimmed text with empty meaning null. */
export const cleanMd = (v: string | null | undefined): string | null => (v == null ? null : v.trim() || null);
