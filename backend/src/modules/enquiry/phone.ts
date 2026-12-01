// Indian mobile numbers only (D-021). Students type them in many ways: "98765 43210",
// "+91-98765-43210", "098765 43210". All of these become "+919876543210".

const MOBILE = /^[6-9]\d{9}$/;

/** The +91 form of an Indian mobile number, or null when it is not one. */
export function normaliseIndianMobile(raw: string): string | null {
  let digits = raw.trim().replace(/[\s\-().]/g, "");
  if (digits.startsWith("+")) {
    if (!digits.startsWith("+91")) return null; // another country's code
    digits = digits.slice(3);
  } else if (digits.length === 12 && digits.startsWith("91")) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }
  return MOBILE.test(digits) ? `+91${digits}` : null;
}

/** "+91 98xxxxx210": enough for staff to tell two numbers apart in a list. */
export function maskPhone(e164: string | null): string | null {
  if (!e164) return null;
  const n = e164.replace(/^\+91/, "");
  return `+91 ${n.slice(0, 2)}xxxxx${n.slice(-3)}`;
}
