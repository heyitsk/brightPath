import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import ExcelJS from "exceljs";
import { prisma } from "../src/lib/prisma";
import { seedReferenceData } from "../prisma/seed/reference";
import { call } from "./helpers";
import { cleanup, createStaff, loginAs } from "./admin-helpers";

const emails: string[] = [];
type H = Record<string, string>;

async function wipe() {
  await prisma.nmcNotice.deleteMany();
  await prisma.college.deleteMany();
  await prisma.importBatch.deleteMany();
  await prisma.fxRate.deleteMany();
  await prisma.country.deleteMany();
  await prisma.state.deleteMany();
  await prisma.source.deleteMany();
}
beforeEach(async () => {
  await wipe();
  await seedReferenceData();
});
afterAll(async () => {
  await wipe();
  await cleanup(emails);
});

async function as(role: "ADMIN" | "EDITOR" | "COUNSELLOR" = "EDITOR") {
  const u = await createStaff(role);
  emails.push(u.email);
  return loginAs(u.email);
}

const csv = (text: string) => new TextEncoder().encode(text);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const auditCount = (action: string, entityId?: string) => prisma.auditLog.count({ where: { action, ...(entityId ? { entityId } : {}) } });
const fieldPaths = (r: { body: unknown }): string[] => ((r.body as any).error.fields ?? []).map((f: any) => f.path);
const body = (r: { body: unknown }) => r.body as any;

async function xlsx(header: string[], rows: unknown[][], sheet = "Sheet1") {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheet);
  ws.addRow(header);
  rows.forEach((r) => ws.addRow(r));
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

function upload(h: H, kind: string, bytes: Uint8Array, name = "file.csv", qs = "") {
  const fd = new FormData();
  fd.append("file", new File([bytes as BlobPart], name));
  return call(`/admin/imports?kind=${kind}${qs}`, { method: "POST", headers: h, body: fd });
}
const commit = (h: H, id: string, json?: unknown) => call(`/admin/imports/${id}/commit`, { method: "POST", headers: h, ...(json ? { json } : {}) });

async function newCollege(h: H, name: string, over: Record<string, unknown> = {}) {
  const ru = await prisma.country.findUniqueOrThrow({ where: { slug: "russia" } });
  const r = await call("/admin/colleges", { method: "POST", headers: h, json: { kind: "ABROAD", name, city: "Kazan", countryId: ru.id, courseLengthMonths: 24, ...over } });
  expect(r.status).toBe(201);
  return body(r).college.id as string;
}
const addRate = (currency = "USD", rateToInr = 88.5) => prisma.fxRate.create({ data: { currency, rateToInr, asOf: new Date("2026-11-01") } });
const feeOf = async (id: string) => {
  const c = await prisma.college.findUniqueOrThrow({ where: { id } });
  return { totalFee: c.totalFee === null ? null : Number(c.totalFee), feeCurrency: c.feeCurrency, feeCheckedAt: c.feeCheckedAt?.toISOString().slice(0, 10) ?? null, totalCourseFeeInr: c.totalCourseFeeInr };
};

describe("access and the upload request itself", () => {
  test("anonymous 401, counsellor 403, write without the CSRF header 403", async () => {
    expect((await call("/admin/imports")).status).toBe(401);
    expect((await call("/admin/imports", { headers: await as("COUNSELLOR") })).status).toBe(403);
    const editor = await as();
    const { "x-bp-admin": _drop, ...readOnly } = editor;
    expect((await upload(readOnly, "COLLEGES", csv("Country,College,City\nRussia,A,B\n"))).status).toBe(403);
    expect((await call("/admin/imports", { headers: editor })).status).toBe(200);
  });

  test("a bad request is refused plainly: no file, unknown kind, empty file, unreadable file, wrong columns", async () => {
    const h = await as();
    const noFile = await call("/admin/imports?kind=COLLEGES", { method: "POST", headers: h, body: new FormData() });
    expect(noFile.status).toBe(422);
    expect((await upload(h, "PEOPLE", csv("x"))).status).toBe(422);
    const empty = await upload(h, "COLLEGES", new Uint8Array(), "empty.csv");
    expect([empty.status, fieldPaths(empty)]).toEqual([422, ["file"]]);
    const pdf = await upload(h, "COLLEGES", csv("%PDF"), "notes.pdf");
    expect([pdf.status, fieldPaths(pdf)]).toEqual([422, ["file"]]);
    const wrong = await upload(h, "COLLEGES", csv("Foo,Bar\n1,2\n"));
    expect(body(wrong).error.message).toContain('needs a header row with at least the columns "College" and "Country"');
    expect((await upload(h, "FEES", csv("College,Year,Tuition,Currency\nA,1,100,USD\n"))).status).toBe(422); // retired kind (D-293)
    expect(await prisma.importBatch.count()).toBe(0); // nothing is recorded for a file that could not be read
  });
});

describe("templates", () => {
  test("each kind downloads as CSV, and the colleges template can itself be uploaded", async () => {
    const h = await as();
    const t = await call("/admin/imports/templates/COLLEGES", { headers: h });
    expect(t.status).toBe(200);
    expect(t.headers.get("content-type")).toContain("text/csv");
    expect(t.headers.get("content-disposition")).toContain("colleges-template.csv");
    expect(t.text.split("\r\n")[0]).toContain("Course length (months),Total fee,Fee currency,Fee checked on");
    expect(t.text.split("\r\n")[0]).toContain("Description,NMC recognised,NMC checked on,Source link,Source checked on,WDOMS listing,WDOMS checked on,Course length meets NMC 2021,Taught in English for NMC 2021,Internship meets NMC 2021,NMC 2021 checked on");

    const up = await upload(h, "COLLEGES", csv(t.text), "template.csv");
    expect(up.status).toBe(201);
    expect(body(up).preview).toMatchObject({ totalRows: 2, counts: { CREATE: 2, ERROR: 0 }, ignoredColumns: [] });

    expect((await call("/admin/imports/templates/FEES", { headers: h })).status).toBe(422); // retired kind
    expect((await call("/admin/imports/templates/PEOPLE", { headers: h })).status).toBe(422);
  });
});

describe("the upload -> preview -> save workflow", () => {
  const sheet = (n = 2) => csv("Country,College,City\n" + Array.from({ length: n }, (_, i) => `Russia,College ${i + 1},Kazan`).join("\n") + "\n");

  test("upload previews without saving anything; the preview can be fetched again; saving writes it once", async () => {
    const h = await as();
    const bytes = await xlsx(["Country", "College", "City"], [["Russia", "Altai", "Barnaul"], ["Georgia", "Alte", "Tbilisi"]], "All colleges");
    const up = await upload(h, "COLLEGES", bytes, "list.xlsx");
    expect(up.status).toBe(201);
    const id = body(up).batch.id as string;
    expect(body(up).batch).toMatchObject({ kind: "COLLEGES", status: "VALIDATED", filename: "list.xlsx", result: null, committedAt: null });
    expect(body(up).preview).toMatchObject({ sheet: "All colleges", totalRows: 2, canSave: true, hasErrors: false, counts: { CREATE: 2 }, groups: { Russia: 1, Georgia: 1 } });
    expect(await prisma.college.count()).toBe(0);

    const get = await call(`/admin/imports/${id}`, { headers: h });
    expect(body(get).preview.counts.CREATE).toBe(2);
    const listed = body(await call("/admin/imports?status=VALIDATED", { headers: h }));
    expect(listed.items.map((b: any) => b.id)).toEqual([id]);

    const saved = await commit(h, id);
    expect(saved.status).toBe(200);
    expect(body(saved)).toMatchObject({ result: { created: 2, updated: 0 }, batch: { status: "COMMITTED", result: { created: 2, updated: 0 } } });
    expect(await prisma.college.count()).toBe(2);

    const after = body(await call(`/admin/imports/${id}`, { headers: h }));
    expect(after.preview).toBeNull();
    expect(after.batch).toMatchObject({ status: "COMMITTED", counts: { CREATE: 2 } });
    expect((await commit(h, id)).status).toBe(409);
    expect(await auditCount("import.upload", id)).toBe(1);
    expect(await auditCount("import.commit", id)).toBe(1);
  });

  test("two people pressing Save at once: exactly one wins, nothing is created twice", async () => {
    const h = await as();
    const id = body(await upload(h, "COLLEGES", sheet(3))).batch.id;
    const results = await Promise.all([commit(h, id), commit(h, id)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.college.count()).toBe(3);
  });

  test("the preview is recomputed when saving: a college added by hand in between is not created twice", async () => {
    const h = await as();
    const id = body(await upload(h, "COLLEGES", csv("Country,College,City\nRussia,Altai State Medical University,Barnaul\n"))).batch.id;
    await newCollege(h, "Altai State Medical University");
    expect(body(await call(`/admin/imports/${id}`, { headers: h })).preview.counts).toMatchObject({ CREATE: 0, UNCHANGED: 1 });
    const saved = await commit(h, id);
    expect(body(saved).result).toEqual({ created: 0, updated: 0, feesSet: 0, sourcesLinked: 0 });
    expect(await prisma.college.count()).toBe(1);
  });

  test("rows with problems: errors come first, saving is refused and names the rows, 'skip bad rows' saves only the valid ones", async () => {
    const h = await as();
    const up = await upload(h, "COLLEGES", csv("Country,College,City\nRussia,Good One,Kazan\nAtlantis,Bad One,Nowhere\nRussia,Good Two,Ufa\n"));
    expect(body(up).preview).toMatchObject({ hasErrors: true, canSave: true, counts: { CREATE: 2, ERROR: 1 } });
    expect(body(up).preview.items[0]).toMatchObject({ action: "ERROR", line: 3, label: "Bad One" });
    const id = body(up).batch.id;

    const refused = await commit(h, id);
    expect(refused.status).toBe(422);
    expect(body(refused).error.message).toContain("1 row has a problem, so nothing was saved");
    expect(fieldPaths(refused)).toEqual(["row 3"]);
    expect(await prisma.college.count()).toBe(0);

    const ok = await commit(h, id, { skipBadRows: true });
    expect(body(ok).result).toEqual({ created: 2, updated: 0, feesSet: 0, sourcesLinked: 0 });
    const detail = body(await call(`/admin/imports/${id}`, { headers: h }));
    expect(detail.errors).toEqual([{ line: 3, label: "Bad One", message: expect.stringContaining("Atlantis") }]); // kept as a record
  });

  test("preview can be filtered by action and paged; the order is errors first otherwise", async () => {
    const h = await as();
    await newCollege(h, "College 1"); // exists already -> UNCHANGED
    const up = await upload(h, "COLLEGES", csv("Country,College,City\nRussia,College 1,Kazan\nRussia,College 2,Kazan\nRussia,College 3,Kazan\nAtlantis,College 4,X\n"));
    const id = body(up).batch.id;
    expect(body(up).preview.items.map((i: any) => i.action)).toEqual(["ERROR", "CREATE", "CREATE", "UNCHANGED"]);
    const q = async (qs: string) => body(await call(`/admin/imports/${id}${qs}`, { headers: h })).preview;
    expect((await q("?action=CREATE")).items.map((i: any) => i.line)).toEqual([3, 4]);
    expect((await q("?action=CREATE&limit=1&offset=1")).items.map((i: any) => i.line)).toEqual([4]);
    expect(await q("?action=CREATE&limit=1")).toMatchObject({ itemsTotal: 2, offset: 0 });
    expect((await call(`/admin/imports/${id}?limit=0`, { headers: h })).status).toBe(422);
    expect((await call(`/admin/imports/${id}?action=NOPE`, { headers: h })).status).toBe(422);
  });

  test("preview counts the rows with warnings and can show only those, alone or together with an action", async () => {
    const h = await as();
    await newCollege(h, "College 1", { city: "Moscow" }); // the file's city differs -> UNCHANGED with a warning
    const up = await upload(h, "COLLEGES", csv("Country,College,City,MBBS seats\nRussia,College 1,Kazan,\nRussia,College 2,Kazan,100\nRussia,College 3,Kazan,\nAtlantis,College 4,X,\n"));
    const id = body(up).batch.id;
    expect(body(up).preview.warningsCount).toBe(2);
    const q = async (qs: string) => body(await call(`/admin/imports/${id}${qs}`, { headers: h })).preview;
    const only = await q("?warnings=true");
    expect(only.items.map((i: any) => i.line)).toEqual([3, 2]); // CREATE before UNCHANGED, as in the unfiltered order
    expect(only.items.every((i: any) => i.warnings.length > 0)).toBe(true);
    expect(only).toMatchObject({ itemsTotal: 2, warningsCount: 2, totalRows: 4 });
    expect(await q("?warnings=true&action=CREATE")).toMatchObject({ itemsTotal: 1, warningsCount: 2 });
    expect(await q("?warnings=true&limit=1&offset=1")).toMatchObject({ itemsTotal: 2, offset: 1 });
    expect((await q("?warnings=false")).itemsTotal).toBe(4);
    expect((await q("")).itemsTotal).toBe(4);
    expect(body(await upload(h, "COLLEGES", csv("Country,College,City,MBBS seats\nRussia,College 5,Kazan,100\nRussia,College 6,Kazan,\n"), "b.csv", "&warnings=true")).preview).toMatchObject({ itemsTotal: 1, warningsCount: 1 });
    expect((await call(`/admin/imports/${id}?warnings=maybe`, { headers: h })).status).toBe(422);
  });

  test("every upload says who uploaded it: on upload, in the list, on the detail and after saving", async () => {
    const u = await createStaff("EDITOR");
    emails.push(u.email);
    const h = await loginAs(u.email);
    const staff = await prisma.staffUser.findUniqueOrThrow({ where: { email: u.email } });
    const up = await upload(h, "COLLEGES", csv("Country,College,City\nRussia,College 1,Kazan\n"));
    const id = body(up).batch.id;
    expect(body(up).batch).toMatchObject({ createdById: staff.id, createdByName: staff.name });
    expect(body(await call(`/admin/imports/${id}`, { headers: h })).batch.createdByName).toBe(staff.name);
    expect(body(await commit(h, id)).batch.createdByName).toBe(staff.name);
    await prisma.importBatch.create({ data: { kind: "COLLEGES", filename: "cli.csv", fileSha256: "x", status: "COMMITTED" } }); // loaded from the command line
    const list = body(await call("/admin/imports", { headers: await as() })).items as any[];
    expect(list.map((b) => [b.filename, b.createdByName])).toEqual([["cli.csv", null], ["file.csv", staff.name]]);
  });

  test("an unsaved upload can be discarded; a saved one is kept as a record", async () => {
    const h = await as();
    const id = body(await upload(h, "COLLEGES", sheet())).batch.id;
    expect((await call(`/admin/imports/${id}`, { method: "DELETE", headers: h })).status).toBe(200);
    expect((await call(`/admin/imports/${id}`, { headers: h })).status).toBe(404);
    expect((await call(`/admin/imports/${id}`, { method: "DELETE", headers: h })).status).toBe(404);
    expect((await commit(h, id)).status).toBe(404);
    expect(await auditCount("import.discard", id)).toBe(1);

    const kept = body(await upload(h, "COLLEGES", sheet())).batch.id;
    await commit(h, kept);
    expect((await call(`/admin/imports/${kept}`, { method: "DELETE", headers: h })).status).toBe(409);
  });

  test("the same file twice shows a notice that it was already saved", async () => {
    const h = await as();
    const bytes = sheet();
    const first = body(await upload(h, "COLLEGES", bytes)).batch.id;
    await commit(h, first);
    const again = await upload(h, "COLLEGES", bytes);
    expect(body(again).preview.notices.join(" ")).toContain("already saved on");
    expect(body(again).preview.canSave).toBe(false);
  });

  test("list filters by kind and status, newest first", async () => {
    const h = await as();
    const a = body(await upload(h, "COLLEGES", sheet(1))).batch.id;
    const b = body(await upload(h, "COLLEGES", sheet(2))).batch.id;
    await commit(h, a);
    const all = body(await call("/admin/imports", { headers: h }));
    expect(all.items.map((x: any) => x.id)).toEqual([b, a]);
    expect(body(await call("/admin/imports?status=COMMITTED", { headers: h })).items.map((x: any) => x.id)).toEqual([a]);
    expect(body(await call("/admin/imports?kind=FEES", { headers: h })).items).toEqual([]);
  });
});

describe("total fee column of the college upload (D-293)", () => {
  const HEADER = "Kind,Country,State,College,City,Course length (months),Total fee,Fee currency,Fee checked on\n";

  test("new colleges get their whole-course fee: India defaults to INR, abroad uses its currency; rupees follow the rate", async () => {
    const h = await as();
    await addRate();
    const text = HEADER +
      "Abroad,Russia,,Kazan Sample University,Kazan,72,\"37,800\",usd,01/11/2026\n" +
      "India,,Maharashtra,Pune Sample College,Pune,66,4500000,,\n";
    const up = await upload(h, "COLLEGES", csv(text));
    expect(body(up).preview).toMatchObject({ counts: { CREATE: 2, ERROR: 0 }, ignoredColumns: [] });
    const items = body(up).preview.items as any[];
    expect(items.find((i) => i.line === 2).detail).toBe("Kazan, fee USD 37,800");
    expect(items.find((i) => i.line === 3).detail).toBe(`Pune, fee INR ${(4500000).toLocaleString("en-IN")}`);
    expect(await prisma.college.count()).toBe(0);

    const saved = await commit(h, body(up).batch.id);
    expect(body(saved).result).toEqual({ created: 2, updated: 0, feesSet: 2, sourcesLinked: 0 });
    const kazan = await prisma.college.findFirstOrThrow({ where: { name: "Kazan Sample University" } });
    expect(await feeOf(kazan.id)).toEqual({ totalFee: 37800, feeCurrency: "USD", feeCheckedAt: "2026-11-01", totalCourseFeeInr: Math.round(37800 * 88.5) });
    const pune = await prisma.college.findFirstOrThrow({ where: { name: "Pune Sample College" } });
    expect(await feeOf(pune.id)).toMatchObject({ totalFee: 4500000, feeCurrency: "INR", totalCourseFeeInr: 4500000 });
    expect((await feeOf(pune.id)).feeCheckedAt).not.toBeNull(); // no date given = the day it was saved
  });

  test("re-uploading replaces the stored fee (preview shows old -> new); the same fee again is unchanged", async () => {
    const h = await as();
    await addRate();
    const id = await newCollege(h, "Kazan Sample University", { totalFee: 37800, feeCurrency: "USD", city: "Kazan", ownership: "GOVERNMENT" });
    const next = HEADER + "Abroad,Russia,,Kazan Sample University,Kazan,,40000,USD,2026-11-01\n";
    const up = await upload(h, "COLLEGES", csv(next));
    const item = body(up).preview.items[0];
    expect(item).toMatchObject({ action: "UPDATE", changes: expect.arrayContaining([{ field: "total fee", current: "USD 37,800", uploaded: "USD 40,000" }]) });
    expect(item.message).toContain("replaces the stored fee");
    await commit(h, body(up).batch.id);
    expect(await feeOf(id)).toMatchObject({ totalFee: 40000, feeCheckedAt: "2026-11-01", totalCourseFeeInr: Math.round(40000 * 88.5) });

    const same = await upload(h, "COLLEGES", csv(next));
    expect(body(same).preview).toMatchObject({ canSave: false, counts: { UNCHANGED: 1 } });
  });

  test("Excel works too: numbers and real date cells", async () => {
    const h = await as();
    const bytes = await xlsx(["Country", "College", "City", "Total fee", "Fee currency", "Fee checked on"], [["Russia", "Kazan Sample University", "Kazan", 33003.5, "RUB", new Date("2026-10-15")]]);
    const up = await upload(h, "COLLEGES", bytes, "list.xlsx");
    expect(body(up).preview).toMatchObject({ counts: { CREATE: 1, ERROR: 0 } });
    await commit(h, body(up).batch.id);
    expect(await feeOf((await prisma.college.findFirstOrThrow()).id)).toMatchObject({ totalFee: 33003.5, feeCurrency: "RUB", feeCheckedAt: "2026-10-15", totalCourseFeeInr: null });
  });

  test("each kind of bad fee is explained; what can still be saved says what is missing", async () => {
    const h = await as();
    const t = HEADER +
      "Abroad,Russia,,A Uni,Kazan,,5000,,\n" +
      "Abroad,Russia,,B Uni,Kazan,,5000,US,\n" +
      "Abroad,Russia,,C Uni,Kazan,,abc,USD,\n" +
      "Abroad,Russia,,D Uni,Kazan,,100.123,USD,\n" +
      "Abroad,Russia,,E Uni,Kazan,,5000,USD,2099-01-01\n" +
      "Abroad,Russia,,F Uni,Kazan,,5000,EUR,\n" +
      "Abroad,Russia,,G Uni,Kazan,,,USD,\n";
    const by = Object.fromEntries(body(await upload(h, "COLLEGES", csv(t))).preview.items.map((i: any) => [i.line, i]));
    expect(by[2].message).toContain("Fee currency is empty");
    expect(by[3].message).toContain('Fee currency "US" must be a 3-letter code');
    expect(by[4].message).toContain('Total fee "abc" is not a number');
    expect(by[5].message).toContain("more than 2 decimal places");
    expect(by[6].message).toContain("in the future");
    expect(by[7]).toMatchObject({ action: "CREATE" });
    expect(by[7].warnings.join(" ")).toContain("no EUR exchange rate yet");
    expect(by[8]).toMatchObject({ action: "CREATE" });
    expect(by[8].warnings.join(" ")).toContain("Fee currency was given without a Total fee");
  });

  test("a live college is protected: a fee in a currency with no rate is an error; a good fee goes through and re-prices it", async () => {
    const h = await as();
    await addRate("USD", 88.5);
    const id = await newCollege(h, "Live University", { courseLengthMonths: 12, totalFee: 1000, feeCurrency: "USD" });
    const src = (await prisma.source.create({ data: { kind: "OTHER", title: "Notice", url: "https://example.edu/n" } })).id;
    await call(`/admin/colleges/${id}`, { method: "PATCH", headers: h, json: { ownership: "GOVERNMENT", description: "Text.", abroad: { wdomsListed: "LISTED", wdomsCheckedAt: daysAgo(3), teachingLanguage: "English", intakeMonths: [9], nmcLengthOk: true, nmcEnglishOk: true, nmcInternshipOk: true, nmcCheckedAt: daysAgo(3) } } });
    await call(`/admin/colleges/${id}/sources`, { method: "POST", headers: h, json: { sourceId: src, purpose: "FEE_NOTICE", checkedAt: daysAgo(1) } });
    expect((await call(`/admin/colleges/${id}/ready`, { method: "POST", headers: h })).status).toBe(200);

    const noRate = await upload(h, "COLLEGES", csv(HEADER + "Abroad,Russia,,Live University,Kazan,,2000,EUR,\n"));
    expect(body(noRate).preview.items[0]).toMatchObject({ action: "ERROR" });
    expect(body(noRate).preview.items[0].message).toContain("there is no EUR exchange rate");

    const good = await upload(h, "COLLEGES", csv(HEADER + "Abroad,Russia,,Live University,Kazan,,2000,USD,\n"));
    expect(body(good).preview.counts).toMatchObject({ UPDATE: 1, ERROR: 0 });
    await commit(h, body(good).batch.id);
    expect(await prisma.college.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "READY", totalCourseFeeInr: 177000 });
  });
});
