import { createServer, type Server } from "node:net";

export type Mail = { to: string; subject: string; html: string; at: number };
export const inbox: Mail[] = [];

const decode = (raw: string): { headers: string; body: string } => {
  const split = raw.indexOf("\r\n\r\n");
  const headers = raw.slice(0, split);
  let body = raw.slice(split + 4);
  if (/quoted-printable/i.test(raw))
    body = Buffer.from(
      body.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(Number.parseInt(h, 16))),
      "latin1",
    ).toString("utf8");
  return { headers, body };
};
/** Just enough SMTP to receive the auth server's emails. */
export const startSmtp = (port: number): Promise<Server> =>
  new Promise((resolve) => {
    const server = createServer((socket) => {
      let to = "";
      let data: string | null = null;
      let buffer = "";
      socket.write("220 mock\r\n");
      socket.on("error", () => {});
      socket.on("data", (chunk) => {
        buffer += chunk.toString("latin1");
        for (;;) {
          if (data !== null) {
            const end = buffer.indexOf("\r\n.\r\n");
            if (end < 0) return;
            const { headers, body } = decode(buffer.slice(0, end));
            buffer = buffer.slice(end + 5);
            data = null;
            inbox.push({ to, subject: headers.match(/^Subject: (.*)$/im)?.[1] ?? "", html: body, at: Date.now() });
            socket.write("250 ok\r\n");
            continue;
          }
          const nl = buffer.indexOf("\r\n");
          if (nl < 0) return;
          const line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 2);
          if (/^RCPT TO:/i.test(line)) to = line.match(/<([^>]+)>/)?.[1] ?? "";
          if (/^DATA/i.test(line)) {
            data = "";
            socket.write("354 go\r\n");
          } else if (/^QUIT/i.test(line)) socket.end("221 bye\r\n");
          else socket.write("250 ok\r\n");
        }
      });
    });
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
