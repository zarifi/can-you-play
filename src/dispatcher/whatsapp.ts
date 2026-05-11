/**
 * WhatsApp Notification Dispatcher — Twilio WhatsApp Sandbox
 *
 * Sends a WhatsApp message to the uncle via the Twilio WhatsApp Sandbox.
 *
 * Implements Requirements 3.2, 4.1, 4.2.
 *
 * Environment variables required:
 *   TWILIO_ACCOUNT_SID   — Twilio Account SID
 *   TWILIO_AUTH_TOKEN    — Twilio Auth Token
 *   TWILIO_WHATSAPP_FROM — Twilio sandbox number (e.g. whatsapp:+14155238886)
 */

import * as twilio from "twilio";

/**
 * Send a WhatsApp message via the Twilio WhatsApp Sandbox.
 *
 * @param to      Recipient number in E.164 format prefixed with "whatsapp:"
 *                (e.g. "whatsapp:+447700900000")
 * @param message The message body to send.
 *
 * @throws {Error} when the Twilio API call fails. The caller is responsible
 *                 for retry logic (see task 5.2).
 */
export async function sendWhatsApp(to: string, message: string): Promise<void> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_WHATSAPP_FROM;

  if (!accountSid || !authToken || !from) {
    throw new Error(
      "Missing required Twilio environment variables: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM"
    );
  }

  const client = new twilio.Twilio(accountSid, authToken);

  await client.messages.create({
    from,
    to,
    body: message,
  });
}
