import { log } from "@/lib/log";
import { stripe } from "@/providers/stripe";
import { handleStripeEvent, stripeWebhookSecret } from "@/services/billing";

export async function POST(request: Request) {
  const body = await request.text();
  let event: Awaited<ReturnType<ReturnType<typeof stripe>["webhooks"]["constructEventAsync"]>>;
  try {
    event = await stripe().webhooks.constructEventAsync(body, request.headers.get("stripe-signature") ?? "", stripeWebhookSecret());
  } catch {
    return Response.json({ error: "Bad signature" }, { status: 400 });
  }
  try {
    return Response.json({ outcome: await handleStripeEvent(event) });
  } catch (e) {
    // A 500 makes Stripe try again later. The event is not marked as handled.
    log("error", "stripe.webhook_failed", { type: event.type, id: event.id, reason: String(e) });
    return Response.json({ error: "Try again" }, { status: 500 });
  }
}
