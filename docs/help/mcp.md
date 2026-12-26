# Use your own AI assistant (MCP)

MCP is a common way for AI assistants to use other tools. Connect ours and you can ask your usual assistant about your results.

## Connect

1. Make a key under Workspace settings. A read-only key is enough for questions.
2. In your assistant, add a remote MCP server (often called a connector).
3. Use this address: `https://app.alugence.ai/api/mcp`
4. Send the key as a header: `Authorization: Bearer YOUR_KEY`

Many tools accept a settings file like this:

```json
{
  "mcpServers": {
    "alugence": {
      "url": "https://app.alugence.ai/api/mcp",
      "headers": { "Authorization": "Bearer YOUR_KEY" }
    }
  }
}
```

Some assistants only accept servers with their own sign-in page, not a key. We do not support those yet.

## Try asking

- “How visible were we last month, and who was ahead of us?”
- “Which prompts have the most to gain?”
- “What has AI got wrong about us?”

## Safety

A read-only key cannot change anything. A key that can write can add prompts, tasks and notes, and nothing else. Calls count towards the same daily limit as the [REST API](/docs/api).
