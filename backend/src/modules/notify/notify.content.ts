import { env } from "../../config/env";
import { escapeHtml, indiaTime } from "../enquiry/delivery/content";

// The words of the news alert emails. Plain text and HTML say the same thing; every value is
// escaped in the HTML, because source names and errors come from outside.

export interface SourceInfo {
  id: string;
  name: string;
  siteUrl: string | null;
  lastError: string | null;
  lastSuccessAt: Date | null;
}

export interface DigestInfo {
  pending: { total: number; newLast24h: number; byState: Array<{ stateName: string | null; count: number }> };
  attention: Array<{ id: string; name: string; status: string; lastError: string | null }>;
}

type Email = { subject: string; text: string; html: string };

const sourceLink = (id: string) => `${env.PUBLIC_SITE_URL}/admin/news/sources/${id}`;
const newsLink = () => `${env.PUBLIC_SITE_URL}/admin/news`;

function render(intro: string, lines: Array<[string, string]>, link: { href: string; label: string }, footer?: string): { text: string; html: string } {
  const text = [intro, "", ...lines.map(([k, v]) => `${k}: ${v}`), "", `${link.label}: ${link.href}`, ...(footer ? ["", footer] : [])].join("\n");
  const rows = lines
    .map(([k, v]) => `<tr><th align="left" valign="top" style="padding:4px 12px 4px 0;color:#555;font-weight:600;white-space:nowrap">${escapeHtml(k)}</th><td style="padding:4px 0">${escapeHtml(v).replace(/\n/g, "<br>")}</td></tr>`)
    .join("");
  const html =
    `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111">` +
    `<p>${escapeHtml(intro)}</p>` +
    (rows ? `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse">${rows}</table>` : "") +
    `<p><a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a></p>` +
    (footer ? `<p style="color:#777;font-size:12px">${escapeHtml(footer)}</p>` : "") +
    `</div>`;
  return { text, html };
}

const FOOTER = "You get this because your address is in the site setting news.alertEmails.";

export function sourceBrokenEmail(s: SourceInfo, at: Date): Email {
  const subject = `News source broken: ${s.name}`;
  const lines: Array<[string, string]> = [
    ["Source", s.name],
    ["Broken since", indiaTime(at)],
    ["Last error", s.lastError ?? "Not recorded"],
    ["Last good fetch", s.lastSuccessAt ? indiaTime(s.lastSuccessAt) : "Never"],
  ];
  if (s.siteUrl) lines.push(["Official site", s.siteUrl]);
  const intro = "The news tool can no longer read this official site, so new notices from it will be missed until it is fixed. Check the site in a browser: if its layout changed, the source settings need updating.";
  return { subject, ...render(intro, lines, { href: sourceLink(s.id), label: "Open the source in the admin" }, FOOTER) };
}

export function sourceRecoveredEmail(s: SourceInfo, at: Date): Email {
  const subject = `News source working again: ${s.name}`;
  const lines: Array<[string, string]> = [
    ["Source", s.name],
    ["Working again since", indiaTime(at)],
  ];
  const intro = "The news tool can read this official site again. Notices it missed while it was broken are picked up if the site still lists them.";
  return { subject, ...render(intro, lines, { href: sourceLink(s.id), label: "Open the source in the admin" }, FOOTER) };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function digestEmail(d: DigestInfo, today: Date): Email {
  const parts: string[] = [];
  if (d.pending.total > 0) parts.push(plural(d.pending.total, "notice waiting for review", "notices waiting for review"));
  if (d.attention.length > 0) parts.push(plural(d.attention.length, "source needs attention", "sources need attention"));
  const subject = `BrightPath news: ${parts.join(", ")}`;

  const lines: Array<[string, string]> = [];
  if (d.pending.total > 0) {
    lines.push(["Waiting for review", `${d.pending.total} (${d.pending.newLast24h} new in the last 24 hours)`]);
    const top = d.pending.byState.slice(0, 8).map((s) => `${s.stateName ?? "Central (MCC, NMC, NTA)"}: ${s.count}`);
    if (d.pending.byState.length > 8) top.push(`and ${d.pending.byState.length - 8} more`);
    lines.push(["By state", top.join("\n")]);
  }
  if (d.attention.length > 0) {
    const list = d.attention.slice(0, 15).map((s) => `${s.name} (${s.status === "BROKEN" ? "broken" : "having trouble"})${s.lastError ? `: ${s.lastError.slice(0, 120)}` : ""}`);
    if (d.attention.length > 15) list.push(`and ${d.attention.length - 15} more`);
    lines.push(["Sources needing attention", list.join("\n")]);
  }
  const day = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }).format(today);
  const intro = `The news tool's daily summary for ${day}.`;
  return { subject, ...render(intro, lines, { href: newsLink(), label: "Open the news review" }, FOOTER) };
}
