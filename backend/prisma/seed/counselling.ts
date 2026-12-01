// Counselling bodies (Phase 5b): MCC and the counselling authority of each of the 8 starting states.
// Idempotent: existing codes are left alone, so staff edits are never overwritten.
import { prisma } from "../../src/lib/prisma";

const BODIES: Array<{ code: string; name: string; level: "CENTRAL" | "STATE"; stateCode?: string; website: string }> = [
  { code: "MCC", name: "Medical Counselling Committee (DGHS, Government of India)", level: "CENTRAL", website: "https://mcc.nic.in" },
  { code: "UP-DGME", name: "Directorate General of Medical Education and Training, Uttar Pradesh", level: "STATE", stateCode: "UP", website: "https://upneet.gov.in" },
  { code: "MH-CET", name: "State Common Entrance Test Cell, Maharashtra", level: "STATE", stateCode: "MH", website: "https://cetcell.mahacet.org" },
  { code: "RJ-NEET-UG", name: "Rajasthan NEET UG Medical and Dental Admission Board", level: "STATE", stateCode: "RJ", website: "https://rajneetug2025.com" },
  { code: "BR-BCECEB", name: "Bihar Combined Entrance Competitive Examination Board", level: "STATE", stateCode: "BR", website: "https://bceceboard.bihar.gov.in" },
  { code: "MP-DME", name: "Directorate of Medical Education, Madhya Pradesh", level: "STATE", stateCode: "MP", website: "https://dme.mponline.gov.in" },
  { code: "KA-KEA", name: "Karnataka Examinations Authority", level: "STATE", stateCode: "KA", website: "https://cetonline.karnataka.gov.in/kea" },
  { code: "TN-DME", name: "Selection Committee, Directorate of Medical Education, Tamil Nadu", level: "STATE", stateCode: "TN", website: "https://tnmedicalselection.net" },
  { code: "KL-CEE", name: "Commissioner for Entrance Examinations, Kerala", level: "STATE", stateCode: "KL", website: "https://cee.kerala.gov.in" },
];

export async function seedCounsellingBodies() {
  const states = await prisma.state.findMany({ where: { code: { in: BODIES.flatMap((b) => (b.stateCode ? [b.stateCode] : [])) } }, select: { id: true, code: true } });
  const stateId = new Map(states.map((s) => [s.code, s.id]));
  const res = await prisma.counsellingBody.createMany({
    skipDuplicates: true,
    data: BODIES.flatMap((b) => {
      if (b.stateCode && !stateId.has(b.stateCode)) return []; // reference data not seeded yet
      return [{ code: b.code, name: b.name, level: b.level, stateId: b.stateCode ? stateId.get(b.stateCode)! : null, website: b.website }];
    }),
  });
  return { counsellingBodies: res.count };
}
