import { env } from "../../../config/env";
import type { EnquiryForDelivery } from "./types";

// What counsellors see: the email alert and the Sheet row are built from the same plain lines,
// so they always agree. Times are India time. Nothing here is trusted as HTML: the email escapes
// every value, and the Sheet is written with valueInputOption=RAW so nothing becomes a formula.

const SOURCE_LABELS: Record<string, string> = {
  FINDER_UNLOCK: "College Finder (see all results)",
  PREDICTOR: "Rank predictor",
  COLLEGE_PAGE: "College page",
  COMPARE: "Compare",
  CONTACT: "Contact page",
  HEADER_CTA: "Talk to a counsellor",
  COUNTRY_PAGE: "Country page",
  STATE_PAGE: "State counselling page",
  FINDER: "College Finder (call back)",
  HOME: "Home page",
};
const PREFERENCE_LABELS: Record<string, string> = { INDIA: "India", ABROAD: "Abroad", BOTH: "India or abroad" };

const num = (n: number) => new Intl.NumberFormat("en-IN").format(n);
const range = (r: { from: number; to: number }) => (r.from === r.to ? num(r.from) : `${num(r.from)} to ${num(r.to)}`);

export const sourceLabel = (s: string) => SOURCE_LABELS[s] ?? s;

export function indiaTime(d: Date): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).format(d) + " IST";
}

/** "₹35 lakh", "₹1.2 crore", "₹80,000". */
export function rupees(n: number): string {
  if (n >= 10_000_000) return `₹${Math.round((n / 10_000_000) * 100) / 100} crore`;
  if (n >= 100_000) return `₹${Math.round((n / 100_000) * 100) / 100} lakh`;
  return `₹${num(n)}`;
}

/** "AIR 1,23,456 to 1,24,000 (NEET 2024, approximate); OBC rank 45,000" or the reason there is none. */
export function rankLine(e: Pick<EnquiryForDelivery, "context">): string | null {
  const c = e.context;
  if (c.score === null || c.score === undefined) return null;
  const who = `Score ${c.score}${c.category ? `, ${c.category}` : ""}${c.pwd ? ", PwD" : ""}`;
  const r = c.rank;
  if (!r) return `${who}. ${c.rankNote ?? "Rank not worked out."}`;
  if (!r.allIndiaRank) return `${who}. NEET ${r.year}: ${r.outcome === "BELOW_CUTOFF" ? "below the qualifying cut-off" : "no rank for this year"}.`;
  const parts = [`AIR ${range(r.allIndiaRank)} (NEET ${r.year}${r.approximate ? ", approximate" : ""})`];
  if (r.categoryRank && c.category) parts.push(`${c.category} rank ${range(r.categoryRank)}`);
  if (r.qualified === false) parts.push("below the qualifying cut-off");
  return `${who}. ${parts.join("; ")}.`;
}

export const adminLink = (id: string) => `${env.PUBLIC_SITE_URL}/admin/enquiries/${id}`;

/** Label/value pairs, in the order counsellors read them. Empty values are left out. */
export function detailLines(e: EnquiryForDelivery): Array<[string, string]> {
  const c = e.context;
  const lines: Array<[string, string | null | undefined]> = [
    ["Name", e.name],
    ["Phone", e.phoneE164],
    ["City", e.city],
    ["From", sourceLabel(e.source)],
    ["Received", indiaTime(e.receivedAt)],
    ["Repeat", e.isRepeat ? "Yes, this number has enquired before" : null],
    ["Message", e.message],
    ["NEET", rankLine(e)],
    ["Budget", c.budgetInr ? `${rupees(c.budgetInr)} for the whole course` : null],
    ["Home state", c.homeStateSlug],
    ["Wants to study", c.studyPreference ? (PREFERENCE_LABELS[c.studyPreference] ?? c.studyPreference) : null],
    ["Countries", c.countrySlugs?.length ? c.countrySlugs.join(", ") : null],
    ["Colleges", c.collegeSlugs?.length ? c.collegeSlugs.join(", ") : null],
    ["Searched for", c.searchText],
    ["Page", e.pageUrl],
  ];
  return lines.filter((l): l is [string, string] => Boolean(l[1]));
}

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function alertEmail(e: EnquiryForDelivery): { subject: string; text: string; html: string } {
  const lines = detailLines(e);
  const link = adminLink(e.id);
  const subject = `New enquiry: ${e.name}${e.city ? `, ${e.city}` : ""} (${sourceLabel(e.source)})`;
  const text = [`A student asked a counsellor to call them.`, "", ...lines.map(([k, v]) => `${k}: ${v}`), "", `Open in the admin: ${link}`, `Enquiry id: ${e.id}`].join("\n");
  const rows = lines
    .map(([k, v]) => `<tr><th align="left" valign="top" style="padding:4px 12px 4px 0;color:#555;font-weight:600;white-space:nowrap">${escapeHtml(k)}</th><td style="padding:4px 0">${escapeHtml(v).replace(/\n/g, "<br>")}</td></tr>`)
    .join("");
  const html =
    `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111">` +
    `<p>A student asked a counsellor to call them.</p>` +
    `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse">${rows}</table>` +
    `<p><a href="${escapeHtml(link)}">Open in the admin</a></p>` +
    `<p style="color:#777;font-size:12px">Enquiry id: ${escapeHtml(e.id)}</p></div>`;
  return { subject, text, html };
}

/** Sheet columns (plan §5.4). The first column is the enquiry id: retries look it up to avoid a second row. */
export const SHEET_HEADER = ["Enquiry id", "Received (IST)", "Name", "Phone", "City", "From", "Score", "Category", "Rank", "Budget", "Home state", "Wants to study", "Countries", "Colleges", "Searched for", "Message", "Repeat", "Page", "Status"];

export function sheetRow(e: EnquiryForDelivery): string[] {
  const c = e.context;
  const r = c.rank;
  const rank = r?.allIndiaRank ? `AIR ${range(r.allIndiaRank)} (NEET ${r.year}${r.approximate ? ", approx." : ""})` : (c.rankNote ?? "");
  return [
    e.id,
    indiaTime(e.receivedAt),
    e.name,
    e.phoneE164 ?? "",
    e.city ?? "",
    sourceLabel(e.source),
    c.score === null || c.score === undefined ? "" : String(c.score),
    [c.category, c.pwd ? "PwD" : null].filter(Boolean).join(", "),
    rank,
    c.budgetInr ? rupees(c.budgetInr) : "",
    c.homeStateSlug ?? "",
    c.studyPreference ? (PREFERENCE_LABELS[c.studyPreference] ?? c.studyPreference) : "",
    (c.countrySlugs ?? []).join(", "),
    (c.collegeSlugs ?? []).join(", "),
    c.searchText ?? "",
    e.message ?? "",
    e.isRepeat ? "Yes" : "",
    e.pageUrl ?? "",
    e.status,
  ];
}
