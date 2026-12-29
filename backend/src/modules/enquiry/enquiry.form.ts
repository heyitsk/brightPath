import type { FieldError } from "../../lib/errors";
import { fail } from "../college/college.service";
import { normaliseIndianMobile } from "./phone";

// The rules for what a student types. Shared by POST /enquiries and the phone code step before it.

const NAME = /^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u;
const CITY = /^[\p{L}\p{M}][\p{L}\p{M}\d .,'()-]*$/u;
const tidy = (s: string) => s.trim().replace(/\s+/g, " ");

export interface FormInput {
  name: string;
  phone: string;
  city?: string;
  consent: boolean;
  message?: string;
}

/** Every rule at once, so the form can show all the problems together. `extra` = problems found elsewhere. */
export function checkForm(body: FormInput, need: { city: boolean }, extra: FieldError[] = []) {
  const fields: FieldError[] = [];
  const name = tidy(body.name);
  if (name.length < 2 || name.length > 80) fields.push({ path: "name", message: "Enter your name (2 to 80 characters)." });
  else if (!NAME.test(name)) fields.push({ path: "name", message: "Use only letters, spaces, dots, apostrophes and hyphens in the name." });

  const phone = normaliseIndianMobile(body.phone);
  if (!phone) fields.push({ path: "phone", message: "Enter a 10-digit Indian mobile number, such as 98765 43210." });

  const city = tidy(body.city ?? "") || null;
  if (!city && !need.city) {
    // The unlock form with a phone code does not ask for it.
  } else if (!city || city.length < 2 || city.length > 80) fields.push({ path: "city", message: "Enter your city (2 to 80 characters)." });
  else if (!CITY.test(city)) fields.push({ path: "city", message: "Enter the name of your city." });

  if (body.consent !== true) fields.push({ path: "consent", message: "Tick this box so we're allowed to call you." });

  const message = body.message === undefined ? null : body.message.trim() || null;
  if (message && message.length > 1000) fields.push({ path: "message", message: "Keep the message under 1000 characters." });

  fields.push(...extra);
  if (fields.length > 0) fail(fields);
  return { name, phone: phone!, city, message };
}
