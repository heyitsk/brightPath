import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { prisma } from "../src/lib/prisma";
import { seedReferenceData } from "../prisma/seed/reference";
import { seedCounsellingBodies } from "../prisma/seed/counselling";
import { call } from "./helpers";
import { cleanup, createStaff, loginAs } from "./admin-helpers";

const emails: string[] = [];
type H = Record<string, string>;
const body = (r: { body: unknown }) => r.body as any;
const fieldPaths = (r: { body: unknown }): string[] => ((r.body as any).error?.fields ?? []).map((f: any) => f.path);

async function wipe() {
  await prisma.closingRank.deleteMany();
  await prisma.counsellingBody.deleteMany();
  await prisma.nmcNotice.deleteMany();
  await prisma.college.deleteMany();
  await prisma.importBatch.deleteMany();
  await prisma.neetExamYear.deleteMany();
  await prisma.country.deleteMany();
  await prisma.state.deleteMany();
  await prisma.source.deleteMany();
}

let mh: { id: string };
let mcc: { id: string };
let mhBody: { id: string };
beforeEach(async () => {
  await wipe();
  await seedReferenceData();
  await seedCounsellingBodies();
  mh = await prisma.state.findUniqueOrThrow({ where: { code: "MH" } });
  mcc = await prisma.counsellingBody.findUniqueOrThrow({ where: { code: "MCC" } });
  mhBody = await prisma.counsellingBody.findUniqueOrThrow({ where: { code: "MH-CET" } });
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

let n = 0;
async function indiaCollege(over: { status?: "DRAFT" | "READY"; name?: string } = {}) {
  const name = over.name ?? `Sample Government Medical College ${++n}`;
  return prisma.college.create({
    data: { kind: "INDIA", slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name, city: "Pune", stateId: mh.id, ownership: "GOVERNMENT", status: over.status ?? "DRAFT", readyAt: over.status === "READY" ? new Date() : null, indiaProfile: { create: {} } },
  });
}

const row = (over: Record<string, unknown> = {}) => ({
  counsellingBodyId: mcc.id, year: 2025, quota: "ALL_INDIA", categoryLabel: "UR", round: "ROUND_1", closingRank: 12450,
  source: { url: "https://mcc.nic.in/example-2025-r1.pdf", title: "MCC 2025 round 1 allotment" }, ...over,
});

describe("counselling bodies", () => {
  test("any staff can list; editors write; codes are unique; a cited body cannot be deleted", async () => {
    const counsellor = await as("COUNSELLOR");
    const list = await call("/admin/counselling-bodies", { headers: counsellor });
    expect(list.status).toBe(200);
    expect(body(list).items.map((b: any) => b.code)).toContain("MCC");
    expect(body(list).items[0]).toMatchObject({ code: "MCC", level: "CENTRAL", state: null, closingRankCount: 0 });
    expect((await call("/admin/counselling-bodies", { method: "POST", headers: counsellor, json: { code: "X", name: "X", level: "CENTRAL" } })).status).toBe(403);

    const h = await as();
    const ka = await prisma.state.findUniqueOrThrow({ where: { code: "GJ" } });
    const noState = await call("/admin/counselling-bodies", { method: "POST", headers: h, json: { code: "gj-acpug", name: "ACPUGMEC Gujarat", level: "STATE" } });
    expect(noState.status).toBe(422);
    expect(fieldPaths(noState)).toEqual(["stateId"]);
    const ok = await call("/admin/counselling-bodies", { method: "POST", headers: h, json: { code: "gj-acpug", name: "ACPUGMEC Gujarat", level: "STATE", stateId: ka.id, website: "https://medadmgujarat.org" } });
    expect(ok.status).toBe(201);
    expect(body(ok).counsellingBody).toMatchObject({ code: "GJ-ACPUG", level: "STATE", state: { name: "Gujarat" } });
    expect((await call("/admin/counselling-bodies", { method: "POST", headers: h, json: { code: "MCC", name: "dup", level: "CENTRAL" } })).status).toBe(409);
    expect(await prisma.auditLog.count({ where: { action: "counselling-body.create" } })).toBeGreaterThanOrEqual(1);

    const c = await indiaCollege();
    expect((await call(`/admin/colleges/${c.id}/closing-ranks`, { method: "POST", headers: h, json: row() })).status).toBe(201);
    expect((await call(`/admin/counselling-bodies/${mcc.id}`, { method: "DELETE", headers: h })).status).toBe(409);
    expect((await call(`/admin/counselling-bodies/${body(ok).counsellingBody.id}`, { method: "DELETE", headers: h })).status).toBe(200);
  });
});

describe("closing ranks: admin", () => {
  test("create works out the category, creates the source, is audited; counsellors can read but not write", async () => {
    const h = await as();
    const c = await indiaCollege();
    const res = await call(`/admin/colleges/${c.id}/closing-ranks`, { method: "POST", headers: h, json: row({ categoryLabel: "SC-PwD", closingScore: 601 }) });
    expect(res.status).toBe(201);
    expect(body(res).closingRank).toMatchObject({
      year: 2025, quota: "ALL_INDIA", category: "SC", categoryLabel: "SC", isPwd: true, round: "ROUND_1", closingRank: 12450, closingScore: 601,
      counsellingBody: { code: "MCC" }, source: { title: "MCC 2025 round 1 allotment", url: "https://mcc.nic.in/example-2025-r1.pdf" },
    });
    expect(body(res).warnings).toEqual([]);
    expect(await prisma.auditLog.count({ where: { action: "closing-rank.create", entityId: body(res).closingRank.id } })).toBe(1);
    expect(await prisma.source.count({ where: { url: "https://mcc.nic.in/example-2025-r1.pdf" } })).toBe(1);

    const counsellor = await as("COUNSELLOR");
    const list = await call(`/admin/colleges/${c.id}/closing-ranks`, { headers: counsellor });
    expect(list.status).toBe(200);
    expect(body(list)).toMatchObject({ years: [2025], items: [{ categoryLabel: "SC" }] });
    expect((await call(`/admin/colleges/${c.id}/closing-ranks`, { method: "POST", headers: counsellor, json: row() })).status).toBe(403);
  });

  test("a state category that is not national is saved with a warning; an explicit category wins", async () => {
    const h = await as();
    const c = await indiaCollege();
    const r1 = await call(`/admin/colleges/${c.id}/closing-ranks`, { method: "POST", headers: h, json: row({ counsellingBodyId: mhBody.id, quota: "STATE", categoryLabel: "MBC/DNC" }) });
    expect(r1.status).toBe(201);
    expect(body(r1).closingRank).toMatchObject({ category: null, categoryLabel: "MBC/DNC" });
    expect(body(r1).warnings[0]).toContain("not one of the 5 national categories");
    const r2 = await call(`/admin/closing-ranks/${body(r1).closingRank.id}`, { method: "PATCH", headers: h, json: { category: "OBC" } });
    expect(r2.status).toBe(200);
    expect(body(r2).closingRank).toMatchObject({ category: "OBC", categoryLabel: "MBC/DNC" });
    expect(body(r2).warnings).toEqual([]);
  });

  test("refusals: foreign college, MCC with state quota, no source, OTHER without a label, duplicate key", async () => {
    const h = await as();
    const ru = await prisma.country.findUniqueOrThrow({ where: { slug: "russia" } });
    const abroad = await prisma.college.create({ data: { kind: "ABROAD", slug: "kazan-sample", name: "Kazan Sample", city: "Kazan", countryId: ru.id } });
    const a = await call(`/admin/colleges/${abroad.id}/closing-ranks`, { method: "POST", headers: h, json: row() });
    expect(a.status).toBe(422);
    expect(fieldPaths(a)).toEqual(["collegeId"]);

    const c = await indiaCollege();
    const bad = await call(`/admin/colleges/${c.id}/closing-ranks`, { method: "POST", headers: h, json: row({ quota: "STATE", source: null }) });
    expect(bad.status).toBe(422);
    expect(fieldPaths(bad).sort()).toEqual(["quota", "sourceId"]);
    const other = await call(`/admin/colleges/${c.id}/closing-ranks`, { method: "POST", headers: h, json: row({ quota: "OTHER" }) });
    expect(fieldPaths(other)).toEqual(["quotaLabel"]);

    expect((await call(`/admin/colleges/${c.id}/closing-ranks`, { method: "POST", headers: h, json: row() })).status).toBe(201);
    const dup = await call(`/admin/colleges/${c.id}/closing-ranks`, { method: "POST", headers: h, json: row({ categoryLabel: "UR", closingRank: 99 }) });
    expect(dup.status).toBe(409);
    // A different round is a different row.
    expect((await call(`/admin/colleges/${c.id}/closing-ranks`, { method: "POST", headers: h, json: row({ round: "ROUND_2", closingRank: 13000 }) })).status).toBe(201);
  });

  test("two OTHER lists at one college are two rows (the quota label is part of the key); the same label is a duplicate", async () => {
    const h = await as();
    const c = await indiaCollege();
    const post = (over: Record<string, unknown>) => call(`/admin/colleges/${c.id}/closing-ranks`, { method: "POST", headers: h, json: row({ quota: "OTHER", categoryLabel: "Open to all", ...over }) });
    const b1 = await post({ quotaLabel: "AP B1 (open to all India)", closingRank: 5000 });
    expect(b1.status).toBe(201);
    const b2 = await post({ quotaLabel: "AP B2 (AP local)", closingRank: 2000 });
    expect(b2.status).toBe(201);
    // Same list again, spelled in another case with extra spaces: the same row, so refused.
    const dup = await post({ quotaLabel: "  ap b1  (OPEN to all india) ", closingRank: 6000 });
    expect(dup.status).toBe(409);
    // Moving B2's label onto B1's collides; a free label is fine.
    const clash = await call(`/admin/closing-ranks/${body(b2).closingRank.id}`, { method: "PATCH", headers: h, json: { quotaLabel: "AP B1 (open to all India)" } });
    expect(clash.status).toBe(409);
    const ok = await call(`/admin/closing-ranks/${body(b2).closingRank.id}`, { method: "PATCH", headers: h, json: { quotaLabel: "AP B2 local" } });
    expect(ok.status).toBe(200);
    expect((await prisma.closingRank.findMany({ orderBy: { closingRank: "asc" } })).map((r) => [r.quotaLabel, r.quotaKey])).toEqual([
      ["AP B2 local", "ap b2 local"],
      ["AP B1 (open to all India)", "ap b1 (open to all india)"],
    ]);
    // Quotas other than OTHER keep an empty key, so a label there never splits a row.
    const aiq = await call(`/admin/colleges/${c.id}/closing-ranks`, { method: "POST", headers: h, json: row({ quotaLabel: "anything" }) });
    expect(aiq.status).toBe(201);
    expect((await prisma.closingRank.findUniqueOrThrow({ where: { id: body(aiq).closingRank.id } })).quotaKey).toBe("");
    expect((await call(`/admin/colleges/${c.id}/closing-ranks`, { method: "POST", headers: h, json: row({ quotaLabel: "another", closingRank: 1 }) })).status).toBe(409);
  });

  test("warnings: rank above the candidates who appeared; later round much lower", async () => {
    const h = await as();
    const nta = await prisma.source.create({ data: { kind: "NTA", title: "NTA 2025 result" } });
    await prisma.neetExamYear.create({ data: { year: 2025, appeared: 2_000_000, checkedAt: new Date(), sourceId: nta.id } as never });
    const c = await indiaCollege();
    const r1 = await call(`/admin/colleges/${c.id}/closing-ranks`, { method: "POST", headers: h, json: row({ closingRank: 2_100_000 }) });
    expect(body(r1).warnings.join(" ")).toContain("higher than the");
    const r2 = await call(`/admin/colleges/${c.id}/closing-ranks`, { method: "POST", headers: h, json: row({ round: "ROUND_2", closingRank: 900_000 }) });
    expect(body(r2).warnings.join(" ")).toContain("much lower");
  });

  test("edit and delete are audited; deleting keeps the source", async () => {
    const h = await as();
    const c = await indiaCollege();
    const id = body(await call(`/admin/colleges/${c.id}/closing-ranks`, { method: "POST", headers: h, json: row() })).closingRank.id;
    const up = await call(`/admin/closing-ranks/${id}`, { method: "PATCH", headers: h, json: { closingRank: 12999, seats: 4 } });
    expect(up.status).toBe(200);
    expect(body(up).closingRank).toMatchObject({ closingRank: 12999, seats: 4, categoryLabel: "UR", category: "GENERAL" });
    expect((await call(`/admin/closing-ranks/${id}`, { method: "DELETE", headers: h })).status).toBe(200);
    expect(await prisma.closingRank.count()).toBe(0);
    expect(await prisma.source.count({ where: { url: "https://mcc.nic.in/example-2025-r1.pdf" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { entityId: id, action: { in: ["closing-rank.update", "closing-rank.delete"] } } })).toBe(2);
    expect((await call(`/admin/closing-ranks/${id}`, { method: "DELETE", headers: h })).status).toBe(404);
  });
});

describe("closing ranks: bulk upload", () => {
  const header = "College,State,Counselling body,Year,Quota,Category,PwD,Round,Closing rank,Closing score,Source URL,Source,Checked on";
  function upload(h: H, text: string) {
    const fd = new FormData();
    fd.append("file", new File([new TextEncoder().encode(text) as BlobPart], "closing.csv"));
    return call("/admin/imports?kind=CLOSING_RANKS", { method: "POST", headers: h, body: fd });
  }
  const commit = (h: H, id: string, json?: unknown) => call(`/admin/imports/${id}/commit`, { method: "POST", headers: h, ...(json ? { json } : {}) });

  test("preview -> save -> same file again is all unchanged -> a changed rank is an update", async () => {
    const h = await as();
    const c = await indiaCollege({ name: "Pune Sample Medical College" });
    const file = [
      header,
      `${c.name},Maharashtra,MCC,2025,All India,UR,No,1,"12,450",,https://mcc.nic.in/r1.pdf,MCC 2025 R1,2026-11-01`,
      `${c.name},Maharashtra,MCC,2025,AIQ,OBC-NCL,,Round 2,15000,,https://mcc.nic.in/r2.pdf,MCC 2025 R2,2026-11-01`,
      `${c.name},Maharashtra,MH-CET,2025,State,MBC,No,1,18320,612,https://cetcell.mahacet.org/c.pdf,MH 2025 cut-off,2026-11-01`,
      `${c.name},Maharashtra,MH-CET,2025,State,SC PwD,,mop-up,250000,,https://cetcell.mahacet.org/c.pdf,MH 2025 cut-off,2026-11-01`,
    ].join("\n");
    const up = await upload(h, file);
    expect(up.status).toBe(201);
    const p = body(up).preview;
    expect(p.counts).toMatchObject({ CREATE: 4, ERROR: 0 });
    const mbc = p.items.find((i: any) => i.line === 4);
    expect(mbc.warnings.join(" ")).toContain("not one of the 5 national categories");
    expect(p.items.find((i: any) => i.line === 2).detail).toContain("AIR 12,450");

    const saved = await commit(h, body(up).batch.id);
    expect(saved.status).toBe(200);
    expect(body(saved).result).toEqual({ created: 4, updated: 0, colleges: 1, sourcesCreated: 3 });
    const rows = await prisma.closingRank.findMany({ orderBy: { closingRank: "asc" } });
    expect(rows.map((r) => [r.categoryLabel, r.category, r.isPwd, r.round, r.closingRank])).toEqual([
      ["UR", "GENERAL", false, "ROUND_1", 12450],
      ["OBC-NCL", "OBC", false, "ROUND_2", 15000],
      ["MBC", null, false, "ROUND_1", 18320],
      ["SC", "SC", true, "MOP_UP", 250000],
    ]);

    const again = await upload(h, file);
    expect(body(again).preview.counts).toMatchObject({ UNCHANGED: 4, CREATE: 0 });

    const changed = await upload(h, file.replace('"12,450"', "12600"));
    const u = body(changed).preview.items.find((i: any) => i.action === "UPDATE");
    expect(u.changes).toEqual([{ field: "closing rank", current: "12450", uploaded: "12600" }]);
    expect(body(await commit(h, body(changed).batch.id)).result).toMatchObject({ created: 0, updated: 1 });
  });

  test("row errors: unknown college, unknown body, foreign college, bad round, no source, repeated row", async () => {
    const h = await as();
    const c = await indiaCollege({ name: "Pune Sample Medical College" });
    const ru = await prisma.country.findUniqueOrThrow({ where: { slug: "russia" } });
    await prisma.college.create({ data: { kind: "ABROAD", slug: "kazan-sample", name: "Kazan Sample", city: "Kazan", countryId: ru.id } });
    const file = [
      header,
      `Nowhere College,,MCC,2025,AIQ,UR,,1,100,,https://x.org/a.pdf,,`,
      `${c.name},,NOPE,2025,AIQ,UR,,1,100,,https://x.org/a.pdf,,`,
      `Kazan Sample,,MCC,2025,AIQ,UR,,1,100,,https://x.org/a.pdf,,`,
      `${c.name},,MCC,2025,AIQ,UR,,final,100,,https://x.org/a.pdf,,`,
      `${c.name},,MCC,2025,AIQ,UR,,1,100,,,,`,
      `${c.name},,MCC,2025,AIQ,UR,,1,100,,https://x.org/a.pdf,,`,
      `${c.name},,MCC,2025,All India,ur,,R1,100,,https://x.org/a.pdf,,`,
    ].join("\n");
    const p = body(await upload(h, file)).preview;
    const msg = (line: number) => p.items.find((i: any) => i.line === line).message as string;
    expect(p.counts).toMatchObject({ CREATE: 1, ERROR: 6 });
    expect(msg(2)).toContain('no college named "Nowhere College"');
    expect(msg(3)).toContain('Counselling body "NOPE" is not known');
    expect(msg(3)).toContain("MCC");
    expect(msg(4)).toContain("foreign college");
    expect(msg(5)).toContain('Round "final" is not recognised');
    expect(msg(6)).toContain("needs its source");
    expect(msg(8)).toContain("repeats row 7");
  });

  test("Andhra Pradesh B1 and B2 (both OTHER, open to all) are two rows; the same list twice is a repeat; re-upload is unchanged", async () => {
    const h = await as();
    const c = await indiaCollege({ name: "Pune Sample Medical College" });
    const line = (quota: string, rank: number) => `${c.name},Maharashtra,MCC,2025,${quota},,No,1,${rank},,https://mcc.nic.in/ap.pdf,AP 2025,2026-12-01`;
    const file = [header, line("AP B1 open to all India", 5000), line("AP B2 AP local", 2000), line("ap b1  OPEN to all india", 5100)].join("\n");
    const p = body(await upload(h, file)).preview;
    expect(p.counts).toMatchObject({ CREATE: 2, ERROR: 1 });
    expect(p.items.find((i: any) => i.line === 4).message).toContain("repeats row 2");
    const clean = [header, line("AP B1 open to all India", 5000), line("AP B2 AP local", 2000)].join("\n");
    const up = await upload(h, clean);
    expect(body(up).preview.counts).toMatchObject({ CREATE: 2, ERROR: 0 });
    await commit(h, body(up).batch.id);
    const rows = await prisma.closingRank.findMany({ orderBy: { closingRank: "asc" } });
    expect(rows.map((r) => [r.quota, r.quotaLabel, r.quotaKey, r.category, r.closingRank])).toEqual([
      ["OTHER", "AP B2 AP local", "ap b2 ap local", "OPEN", 2000],
      ["OTHER", "AP B1 open to all India", "ap b1 open to all india", "OPEN", 5000],
    ]);
    expect(body(await upload(h, clean)).preview.counts).toMatchObject({ UNCHANGED: 2, CREATE: 0 });
    const changed = await upload(h, clean.replace(",2000,", ",2200,"));
    expect(body(changed).preview.items.find((i: any) => i.action === "UPDATE").changes).toEqual([{ field: "closing rank", current: "2000", uploaded: "2200" }]);
  });

  test("an empty category is saved as open to all; special stray is a round (D-269)", async () => {
    const h = await as();
    const c = await indiaCollege({ name: "Pune Sample Medical College" });
    const file = [
      header,
      `${c.name},Maharashtra,MCC,2026,Deemed,,No,Special stray,401792,,https://mcc.nic.in/r5.pdf,MCC 2026 R5,2026-12-03`,
      `${c.name},Maharashtra,MCC,2026,Deemed,,No,Stray,300000,,https://mcc.nic.in/r4.pdf,MCC 2026 R4,2026-12-03`,
    ].join("\n");
    const up = await upload(h, file);
    const p = body(up).preview;
    expect(p.counts).toMatchObject({ CREATE: 2, ERROR: 0 });
    expect(p.items.find((i: any) => i.line === 2).warnings).toEqual([]);
    await commit(h, body(up).batch.id);
    const rows = await prisma.closingRank.findMany({ orderBy: { closingRank: "asc" } });
    expect(rows.map((r) => [r.categoryLabel, r.category, r.round])).toEqual([
      ["Open to all", "OPEN", "STRAY"],
      ["Open to all", "OPEN", "SPECIAL_STRAY"],
    ]);
  });

  test("the template downloads", async () => {
    const h = await as();
    const t = await call("/admin/imports/templates/CLOSING_RANKS", { headers: h });
    expect(t.status).toBe(200);
    expect(t.text.split("\r\n")[0]).toBe("College,State,Counselling body,Year,Quota,Category,PwD,Round,Closing rank,Closing score,State rank,Seats,Source URL,Source,Checked on");
  });
});

describe("closing ranks: public", () => {
  test("a ready Indian college shows its rows with sources, years and the disclaimer; filters work", async () => {
    const h = await as();
    const c = await indiaCollege({ status: "READY", name: "Pune Ready Medical College" });
    for (const r of [row(), row({ round: "ROUND_2", closingRank: 13000 }), row({ year: 2024, closingRank: 11000 }), row({ counsellingBodyId: mhBody.id, quota: "STATE", categoryLabel: "OBC" })]) {
      expect((await call(`/admin/colleges/${c.id}/closing-ranks`, { method: "POST", headers: h, json: r })).status).toBe(201);
    }
    const res = await call(`/colleges/${c.slug}/closing-ranks`);
    expect(res.status).toBe(200);
    const b = body(res);
    expect(b.years).toEqual([2025, 2024]);
    expect(b.rows.map((r: any) => [r.year, r.quota, r.categoryLabel, r.round])).toEqual([
      [2025, "ALL_INDIA", "UR", "ROUND_1"],
      [2025, "ALL_INDIA", "UR", "ROUND_2"],
      [2025, "STATE", "OBC", "ROUND_1"],
      [2024, "ALL_INDIA", "UR", "ROUND_1"],
    ]);
    expect(b.rows[0]).toMatchObject({ counsellingBody: { code: "MCC" }, source: { title: "MCC 2025 round 1 allotment" }, closingRank: 12450 });
    expect(b.rows[0].id).toBeUndefined();
    expect(b.meta.disclaimer.key).toBe("NOT_GUARANTEED");
    expect(b.definition).toContain("Lower is harder");
    expect(b.lastCheckedAt).toBeString();
    expect(res.headers.get("etag")).toBeTruthy();

    const f = body(await call(`/colleges/${c.slug}/closing-ranks?year=2025&quota=STATE`));
    expect(f.rows).toHaveLength(1);
    expect(f.years).toEqual([2025, 2024]);
    expect(body(await call(`/colleges/${c.slug}/closing-ranks?category=GENERAL&round=ROUND_2`)).rows).toHaveLength(1);

    const page = body(await call(`/colleges/${c.slug}`)).college;
    expect(page.closingRanksSummary).toEqual({ latestYear: 2025, rowCount: 4 });
  });

  test("a draft or foreign college is 404; a ready college without rows has a null summary", async () => {
    const draft = await indiaCollege();
    expect((await call(`/colleges/${draft.slug}/closing-ranks`)).status).toBe(404);
    const ready = await indiaCollege({ status: "READY" });
    expect(body(await call(`/colleges/${ready.slug}`)).college.closingRanksSummary).toBeNull();
    expect(body(await call(`/colleges/${ready.slug}/closing-ranks`))).toMatchObject({ rows: [], years: [], lastCheckedAt: null });
  });

  test("the ETag changes after a write", async () => {
    const h = await as();
    const c = await indiaCollege({ status: "READY" });
    const first = await call(`/colleges/${c.slug}/closing-ranks`);
    await call(`/admin/colleges/${c.id}/closing-ranks`, { method: "POST", headers: h, json: row() });
    const second = await call(`/colleges/${c.slug}/closing-ranks`, { headers: { "if-none-match": first.headers.get("etag")! } });
    expect(second.status).toBe(200);
  });
});
