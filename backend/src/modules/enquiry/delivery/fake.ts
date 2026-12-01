import type { DeliveryChannelName } from "../enquiry.queue";
import { PermanentDeliveryError, type DeliveryAdapter, type EnquiryForDelivery, type SendResult } from "./types";

export interface FakeAdapter extends DeliveryAdapter {
  sent: EnquiryForDelivery[];
  /** Non-null = "not set up yet" with this reason. */
  notReady: string | null;
  /** The next N sends fail with a temporary error. */
  failTimes: number;
  /** Non-null = every send fails for good with this message. */
  failPermanently: string | null;
  /** Enquiry ids whose provider copy was erased. */
  erased: string[];
}

/** An adapter that records what it was asked to send instead of calling a provider. Tests script it. */
export function createFakeAdapter(channel: DeliveryChannelName): FakeAdapter {
  const fake: FakeAdapter = {
    channel,
    sent: [],
    notReady: null,
    failTimes: 0,
    failPermanently: null,
    erased: [],
    async notReadyReason() {
      return fake.notReady;
    },
    async send(enquiry: EnquiryForDelivery): Promise<SendResult> {
      if (fake.failPermanently) throw new PermanentDeliveryError(fake.failPermanently);
      if (fake.failTimes > 0) {
        fake.failTimes--;
        throw new Error(`${channel} provider answered 503`);
      }
      fake.sent.push(enquiry);
      return { externalRef: `${channel.toLowerCase()}-ref-${fake.sent.length}` };
    },
    async erase(enquiryId: string) {
      if (fake.failTimes > 0) {
        fake.failTimes--;
        throw new Error(`${channel} provider answered 503`);
      }
      fake.erased.push(enquiryId);
      return { erased: true };
    },
  };
  return fake;
}
