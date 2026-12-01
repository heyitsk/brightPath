import type { DeliveryChannelName } from "../enquiry.queue";

/** What a delivery needs to know about one enquiry (read fresh from the database for each attempt). */
export interface EnquiryForDelivery {
  id: string;
  receivedAt: Date;
  name: string;
  phoneE164: string | null;
  city: string | null;
  message: string | null;
  source: string;
  status: string;
  isRepeat: boolean;
  pageUrl: string | null;
  context: EnquiryContext;
}

/** The JSON stored in `enquiries.context` by step 6a (every part may be null or empty). */
export interface EnquiryContext {
  score?: number | null;
  category?: string | null;
  pwd?: boolean | null;
  rank?: {
    year: number;
    outcome: string;
    allIndiaRank: { from: number; to: number } | null;
    categoryRank: { from: number; to: number } | null;
    approximate: boolean;
    qualified: boolean | null;
  } | null;
  rankNote?: string | null;
  budgetInr?: number | null;
  homeStateSlug?: string | null;
  studyPreference?: string | null;
  countrySlugs?: string[];
  collegeSlugs?: string[];
  searchText?: string | null;
}

export interface SendResult {
  /** The provider's reference: the Sheet range written, or the email id. */
  externalRef: string | null;
}

export interface DeliveryAdapter {
  channel: DeliveryChannelName;
  /** Null when the channel can send; otherwise why not, in plain words ("RESEND_API_KEY is not set"). */
  notReadyReason(): Promise<string | null>;
  send(enquiry: EnquiryForDelivery): Promise<SendResult>;
  /**
   * Remove what an earlier send left with the provider, when that is possible (anonymising, 6c).
   * Only the Sheet can: an email already in someone's inbox cannot be recalled.
   */
  erase?(enquiryId: string): Promise<{ erased: boolean }>;
}

/**
 * A failure that retrying cannot fix (a wrong key, a Sheet not shared with the service account).
 * The delivery is marked FAILED at once; staff fix the setting and send it again from the admin.
 */
export class PermanentDeliveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentDeliveryError";
  }
}

/** Common HTTP outcome handling for the providers: 429/5xx/timeouts are retried, other 4xx are permanent. */
export async function failureFromResponse(provider: string, res: Response): Promise<Error> {
  let detail = "";
  try {
    detail = (await res.text()).slice(0, 300).replace(/\s+/g, " ").trim();
  } catch {
    /* body unreadable */
  }
  const message = `${provider} answered ${res.status}${detail ? `: ${detail}` : ""}`;
  const retryable = res.status === 408 || res.status === 409 || res.status === 429 || res.status >= 500;
  return retryable ? new Error(message) : new PermanentDeliveryError(message);
}

/** Network calls the adapters make. Swappable in tests. */
export const http = { fetch: (input: string, init?: RequestInit) => fetch(input, init) };

export const PROVIDER_TIMEOUT_MS = 15_000;
