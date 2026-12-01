import type { DeliveryChannelName } from "../enquiry.queue";
import { googleSheetsAdapter } from "./google-sheets";
import { resendAdapter } from "./resend";
import type { DeliveryAdapter } from "./types";

/** The adapter used for each channel. Tests swap in fakes (`delivery/fake.ts`). */
export const deliveryAdapters: Record<DeliveryChannelName, DeliveryAdapter> = {
  GOOGLE_SHEET: googleSheetsAdapter,
  EMAIL: resendAdapter,
};

export const realDeliveryAdapters = { ...deliveryAdapters };
