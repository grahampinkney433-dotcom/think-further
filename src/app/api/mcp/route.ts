import { jsonError, keyFrom } from "@/services/api";
import { handleMcp } from "@/services/mcp";

export async function POST(req: Request): Promise<Response> {
  try {
    return await handleMcp(req, await keyFrom(req));
  } catch (e) {
    return jsonError(e);
  }
}
/** There is no stream to listen to and no session to end, because nothing is kept between requests. */
const no = () => new Response(null, { status: 405, headers: { allow: "POST" } });

export { no as DELETE, no as GET };
