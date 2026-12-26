import { openApi } from "@/services/api";

export const GET = () => Response.json(openApi(), { headers: { "cache-control": "public, max-age=3600", "access-control-allow-origin": "*" } });
