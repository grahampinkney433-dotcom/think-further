# Webhooks

We send a message to your own address when an alert fires.

Add the address under Workspace settings. It must start with `https://`. We show a signing secret once.

## What arrives

```json
{
  "type": "alert.visibility_drop",
  "title": "Fernbrook Coffee: AI is naming you less often: 31%, down from 42%",
  "detail": "In the last 7 days you were named in 87 of 280 answers.",
  "link": "https://app.alugence.ai/p/...",
  "data": { "id": "…", "kind": "visibility_drop", "project_id": "…", "project": "Fernbrook Coffee" },
  "sent_at": "2026-05-31T07:12:00.000Z"
}
```

## Check it came from us

Each message has an `alugence-signature` header: `t=TIME,v1=SIGNATURE`. The signature is an HMAC-SHA256 of the time, a full stop and the body, using your secret.

```js
import { createHmac, timingSafeEqual } from "node:crypto";

function fromAlugence(body, header, secret) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const expected = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  const fresh = Math.abs(Date.now() / 1000 - Number(t)) < 300;
  return fresh && v1.length === expected.length && timingSafeEqual(Buffer.from(v1), Buffer.from(expected));
}
```

Use the body exactly as it arrived, before turning it into JSON. Answer with any 2xx status within ten seconds. After ten failures in a row we switch the address off.
