export interface SessionState {
  pk: "SESSION";
  state: "unknown" | "pending" | "affirmative" | "negative";
  requestId: string | null;
  sentAt: string | null;        // ISO 8601
  respondedAt: string | null;   // ISO 8601
  responseType: "affirmative" | "negative" | null;
}

export interface PlayRequest {
  requestId: string;
  message: string;              // Always "Dae Mohammad can you play?"
  channel: "whatsapp";
  dispatchedAt: string;         // ISO 8601
  confirmationReceivedAt: string | null;
  retryCount: number;           // 0–3
  status: "dispatching" | "confirmed" | "failed";
}
