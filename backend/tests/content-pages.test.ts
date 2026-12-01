import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { prisma } from "../src/lib/prisma";
import { call } from "./helpers";
import { cleanup, createStaff, loginAs } from "./admin-helpers";

const emails: string[] = [];
type H = Record<string, string>;
const body = (r: { body: unknown }) => r.body as any;
const fieldPaths = (r: { body: unknown }): string[] => ((r.body as any).error?.fields ?? []).map((f: any) => f.path);

async function wipe() {
  await prisma.faq.deleteMany({ where: { scope: "GUIDE" } });
  await prisma.contentPage.deleteMany();
  await prisma.countryContent.deleteMany();
  await prisma.stateCounselling.deleteMany();
  await prisma.closingRank.deleteMany();
  await prisma.source.deleteMany();
}
let src: { id: string };
beforeEach(async () => {
  await wipe();
  src = await prisma.source.create({ data: { kind: "NMC", title: "NMC FMGL Regulations 2021", url: "https://www.nmc.org.in/fmgl" } });
});
afterAll(async () => {
  await wipe();
  await cleanup(emails);
});

async function as(role: "ADMIN" | "EDITOR" | "COUNSELLOR" = "EDITOR"): Promise<H> {
  const u = await createStaff(role);
  emails.push(u.email);
  return loginAs(u.email);
}
const create = (h: H, json: unknown) => call("/admin/pages", { method: "POST", headers: h, json });
const patch = (h: H, id: string, json: unknown) => call(`/admin/pages/${id}`, { method: "PATCH", headers: h, json });
const publish = (h: H, id: string) => call(`/admin/pages/${id}/publish`, { method: "POST", headers: h });

describe("guides and site pages: admin", () => {
  test("create a draft; slug rules; counsellors read but cannot write", async () => {
    const h = await as();
    const r = await create(h, { kind: "GUIDE", slug: "AIQ-or-State-Quota", title: "AIQ or state quota: where to apply" });
    expect(r.status).toBe(201);
    expect(body(r).page).toMatchObject({ slug: "aiq-or-state-quota", kind: "GUIDE", status: "DRAFT", slugLocked: false });
    expect(body(r).missing.map((m: any) => m.field)).toEqual(["body", "summary", "sources", "lastCheckedAt"]);
    expect(fieldPaths(await create(h, { kind: "GUIDE", slug: "aiq-or-state-quota", title: "Again" }))).toEqual(["slug"]);
    expect(fieldPaths(await create(h, { kind: "LEGAL", slug: "privacy policy", title: "Privacy" }))).toEqual(["slug"]);
    expect(fieldPaths(await create(h, { kind: "ABOUT", slug: "about", title: "About", body: "<p>hi</p>" }))).toEqual(["body"]);

    const c = await as("COUNSELLOR");
    expect(body(await call("/admin/pages?kind=GUIDE", { headers: c })).items).toHaveLength(1);
    expect((await create(c, { kind: "ABOUT", slug: "about", title: "About" })).status).toBe(403);
  });

  test("a guide needs body, summary, a source and a check date; a site page needs only its body", async () => {
    const h = await as();
    const g = body(await create(h, { kind: "GUIDE", slug: "nmc-rules", title: "NMC rules" })).page;
    expect(fieldPaths(await publish(h, g.id))).toEqual(["body", "summary", "sources", "lastCheckedAt"]);
    await patch(h, g.id, { body: "## The rules\n- 54 months", summary: "What the 2021 rules require", lastCheckedAt: "2026-11-30", sources: [{ sourceId: src.id, checkedAt: "2026-11-30" }] });
    const p = await publish(h, g.id);
    expect(p.status).toBe(200);
    expect(body(p).page).toMatchObject({ status: "PUBLISHED", slugLocked: true });

    const about = body(await create(h, { kind: "ABOUT", slug: "about", title: "About us" })).page;
    expect(fieldPaths(await publish(h, about.id))).toEqual(["body"]);
    await patch(h, about.id, { body: "We help students." });
    expect((await publish(h, about.id)).status).toBe(200);
  });

  test("published: slug fixed, cannot become incomplete, cannot be deleted; drafts can be deleted", async () => {
    const h = await as();
    const g = body(await create(h, { kind: "GUIDE", slug: "neet-cut-off", title: "NEET cut-off", body: "Text", summary: "S", lastCheckedAt: "2026-11-30", sources: [{ sourceId: src.id, checkedAt: "2026-11-30" }] })).page;
    await publish(h, g.id);
    expect(fieldPaths(await patch(h, g.id, { slug: "neet-cutoff" }))).toEqual(["slug"]);
    expect(fieldPaths(await patch(h, g.id, { sources: [] }))).toEqual(["sources"]);
    expect((await call(`/admin/pages/${g.id}`, { method: "DELETE", headers: h })).status).toBe(409);
    await call(`/admin/pages/${g.id}/unpublish`, { method: "POST", headers: h });
    expect(fieldPaths(await patch(h, g.id, { slug: "neet-cutoff" }))).toEqual(["slug"]); // still fixed after unpublishing
    expect((await call(`/admin/pages/${g.id}`, { method: "DELETE", headers: h })).status).toBe(409);

    const d = body(await create(h, { kind: "LEGAL", slug: "terms", title: "Terms" })).page;
    expect((await patch(h, d.id, { slug: "terms-of-use" })).status).toBe(200);
    expect((await call(`/admin/pages/${d.id}`, { method: "DELETE", headers: h })).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: { startsWith: "content-page." }, entityId: d.id } })).toBe(3);
  });
});

describe("guides and site pages: public", () => {
  test("pages, guide list and guide with FAQs; drafts are 404; guides are not served as pages", async () => {
    const h = await as();
    const about = body(await create(h, { kind: "ABOUT", slug: "about", title: "About us", body: "We **help**." })).page;
    expect((await call("/pages/about")).status).toBe(404);
    await publish(h, about.id);
    const pr = await call("/pages/about");
    expect(pr.status).toBe(200);
    expect(body(pr).page).toMatchObject({ slug: "about", kind: "ABOUT", title: "About us", body: "We **help**.", sources: [] });
    expect(pr.headers.get("etag")).toBeTruthy();

    const mk = async (slug: string, sort: number) => {
      const g = body(await create(h, { kind: "GUIDE", slug, title: slug, body: "B", summary: `About ${slug}`, sort, lastCheckedAt: "2026-11-30", sources: [{ sourceId: src.id, checkedAt: "2026-11-30" }] })).page;
      await publish(h, g.id);
      return g;
    };
    const second = await mk("documents-mbbs-abroad", 20);
    await mk("nmc-rules", 10);
    await create(h, { kind: "GUIDE", slug: "draft-guide", title: "Draft" });

    expect(body(await call("/guides")).items.map((i: any) => i.slug)).toEqual(["nmc-rules", "documents-mbbs-abroad"]);
    await call(`/admin/faqs?scope=GUIDE&refId=${second.id}`, { method: "PUT", headers: h, json: { items: [{ question: "Passport?", answer: "Yes, valid 18 months." }] } });
    const gr = body(await call("/guides/documents-mbbs-abroad"));
    expect(gr.guide).toMatchObject({ slug: "documents-mbbs-abroad", summary: "About documents-mbbs-abroad", sources: [{ title: "NMC FMGL Regulations 2021" }] });
    expect(gr.faqs).toEqual([{ question: "Passport?", answer: "Yes, valid 18 months." }]);
    expect(body(await call("/faqs?scope=GUIDE&ref=documents-mbbs-abroad")).items).toHaveLength(1);

    expect((await call("/guides/draft-guide")).status).toBe(404);
    expect((await call("/pages/nmc-rules")).status).toBe(404); // a guide is not a site page
    expect((await call("/guides/about")).status).toBe(404); // and a page is not a guide
    // FAQ refs for GUIDE must be a guide page.
    expect((await call(`/admin/faqs?scope=GUIDE&refId=${about.id}`, { method: "PUT", headers: h, json: { items: [] } })).status).toBe(404);
  });
});
