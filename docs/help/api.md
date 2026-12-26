# REST API

Everything you see in the app, in a form other software can read. The full list, with every field, is in the [OpenAPI file](/api/v1/openapi.json).

## Your key

An owner or admin can make a key under Workspace settings. Choose which projects it can see, and whether it can only read. We show it once.

Send it with every request:

```bash
curl https://app.alugence.ai/api/v1/projects \
  -H "Authorization: Bearer YOUR_KEY"
```

Then use a project's `id`:

```bash
curl "https://app.alugence.ai/api/v1/projects/PROJECT_ID/overview?range=28" \
  -H "Authorization: Bearer YOUR_KEY"
```

## Dates and filters

Most addresses take `range` (7, 28, 90 or 365) or `from` and `to` as `YYYY-MM-DD`, and `engine`, `topic`, `tag`, `country` and `branded`.

## Limits

{{api-limits}}

You can also make up to {{api-minute}} calls a minute. Past either limit you get a `429` answer, and nothing is charged.

## Errors

Errors come back as JSON with a plain message:

```json
{ "error": { "code": "invalid_input", "message": "from: Use a date like 2026-05-31." } }
```

| Status | Meaning |
| --- | --- |
| 400 | Something in the request is not right |
| 401 | The key is missing or has been switched off |
| 403 | The key can only read, or the plan has ended |
| 404 | No such project, or this key cannot see it |
| 429 | Too many calls |

## What is left out

Answer wording, single orders and single leads are not available through the API. You can see them in the app.
