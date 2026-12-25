import type { IncomingMessage, ServerResponse } from "node:http";
export function handleIntegrations(_req: IncomingMessage, _res: ServerResponse, _url: URL, _body?: string, _self?: string): boolean {
  return false;
}
