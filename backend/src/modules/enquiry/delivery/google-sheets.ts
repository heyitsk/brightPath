import { createSign } from "node:crypto";
import { env } from "../../../config/env";
import { SHEET_HEADER, sheetRow } from "./content";
import { failureFromResponse, http, PermanentDeliveryError, PROVIDER_TIMEOUT_MS, type DeliveryAdapter } from "./types";

// One row per enquiry in the counsellors' Google Sheet, through the Sheets REST API with a service
// account (no SDK). Auth: a JWT signed with the account's private key (RS256) is exchanged for an
// access token, kept until shortly before it expires. Before appending, column A is searched for
// the enquiry id, so a retry after a timed-out append never creates a second row.

const SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";

interface ServiceAccount {
  client_email: string;
  private_key: string;
}

export function serviceAccount(): ServiceAccount | null {
  if (!env.GOOGLE_SERVICE_ACCOUNT_JSON_B64) return null;
  return JSON.parse(Buffer.from(env.GOOGLE_SERVICE_ACCOUNT_JSON_B64, "base64").toString("utf8")) as ServiceAccount;
}

const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");

/** The signed assertion Google's token endpoint accepts for a service account. */
export function signServiceAccountJwt(account: ServiceAccount, nowSec = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: account.client_email, scope: SCOPE, aud: TOKEN_URL, iat: nowSec, exp: nowSec + 3600 }));
  const signature = createSign("RSA-SHA256").update(`${header}.${claims}`).sign(account.private_key);
  return `${header}.${claims}.${b64url(signature)}`;
}

let cachedToken: { value: string; expiresAt: number } | null = null;
export function forgetGoogleToken() {
  cachedToken = null;
}

async function call(url: string, init: RequestInit, what: string): Promise<Response> {
  try {
    return await http.fetch(url, { ...init, signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS) });
  } catch (err) {
    throw new Error(`Google ${what} could not be reached: ${(err as Error).message}`);
  }
}

async function accessToken(account: ServiceAccount): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const res = await call(
    TOKEN_URL,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signServiceAccountJwt(account) }).toString(),
    },
    "sign-in",
  );
  if (!res.ok) throw await failureFromResponse("Google sign-in", res);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
  return body.access_token;
}

/** `'Enquiries'!A:A`, quoted so a tab name with spaces or quotes works. */
const range = (cells: string) => `'${env.GOOGLE_SHEET_TAB.replace(/'/g, "''")}'!${cells}`;

async function sheets(account: ServiceAccount, path: string, init: RequestInit = {}): Promise<Response> {
  const url = `${SHEETS_API}/${encodeURIComponent(env.GOOGLE_SHEET_ID!)}${path}`;
  const run = async () => call(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${await accessToken(account)}`, "content-type": "application/json" } }, "Sheets");
  let res = await run();
  if (res.status === 401) {
    forgetGoogleToken(); // revoked or expired early: sign in again once
    res = await run();
  }
  if (res.status === 403 || res.status === 404) {
    const detail = (await res.text().catch(() => "")).slice(0, 200).replace(/\s+/g, " ");
    throw new PermanentDeliveryError(
      `Google Sheets answered ${res.status}: check that the Sheet ${env.GOOGLE_SHEET_ID} exists, has a tab named "${env.GOOGLE_SHEET_TAB}", and is shared (Editor) with ${account.client_email}. ${detail}`.trim(),
    );
  }
  if (!res.ok) throw await failureFromResponse("Google Sheets", res);
  return res;
}

async function append(account: ServiceAccount, rows: string[][]): Promise<string | null> {
  const res = await sheets(account, `/values/${encodeURIComponent(range("A1"))}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: "POST",
    body: JSON.stringify({ values: rows }),
  });
  const body = (await res.json().catch(() => ({}))) as { updates?: { updatedRange?: string } };
  return body.updates?.updatedRange ?? null;
}

/** Row numbers (1-based) of column A, or where the enquiry id already is. */
async function columnA(account: ServiceAccount): Promise<string[]> {
  const res = await sheets(account, `/values/${encodeURIComponent(range("A:A"))}?majorDimension=COLUMNS`);
  const body = (await res.json()) as { values?: string[][] };
  return body.values?.[0] ?? [];
}

export const googleSheetsAdapter: DeliveryAdapter = {
  channel: "GOOGLE_SHEET",

  async notReadyReason() {
    if (!env.GOOGLE_SERVICE_ACCOUNT_JSON_B64 || !env.GOOGLE_SHEET_ID) return "GOOGLE_SERVICE_ACCOUNT_JSON_B64 and GOOGLE_SHEET_ID are not set on the server.";
    return null;
  },

  async send(enquiry) {
    const account = serviceAccount();
    if (!account || !env.GOOGLE_SHEET_ID) throw new PermanentDeliveryError("The Google Sheet is not set up.");

    const ids = await columnA(account);
    const existing = ids.indexOf(enquiry.id);
    if (existing >= 0) return { externalRef: range(`A${existing + 1}`) }; // an earlier attempt got through

    const rows = ids.length === 0 ? [SHEET_HEADER, sheetRow(enquiry)] : [sheetRow(enquiry)];
    return { externalRef: await append(account, rows) };
  },

  // Anonymising: the row is found by the enquiry id in column A (never by a stored row number, so
  // sorting or filtering the Sheet cannot make it blank the wrong student). The id stays, so the
  // row still lines up with the database; every other cell is emptied and the name says why.
  async erase(enquiryId) {
    const account = serviceAccount();
    if (!account || !env.GOOGLE_SHEET_ID) throw new Error("The Google Sheet is not set up, so its row cannot be cleared yet.");
    const row = (await columnA(account)).indexOf(enquiryId) + 1;
    if (row === 0) return { erased: false };
    const blank = SHEET_HEADER.map((_, i) => (i === 0 ? enquiryId : i === 2 ? "Anonymised" : ""));
    await sheets(account, `/values/${encodeURIComponent(range(`A${row}`))}?valueInputOption=RAW`, { method: "PUT", body: JSON.stringify({ values: [blank] }) });
    return { erased: true };
  },
};
