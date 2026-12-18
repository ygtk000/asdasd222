import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { generate } from 'selfsigned';
import { WebSocketServer, type WebSocket } from 'ws';
import type { HttpResponse, LcuEvent } from '../types';

export interface FakeLcuServer {
  port: number;
  push(e: LcuEvent): void;
  /** Ham mesaj yollar (bozuk JSON testleri için). */
  pushRaw(text: string): void;
  closeSockets(): void;
  requests: { method: string; path: string; body: unknown }[];
  /** WebSocket istemcilerinden gelen metin mesajları. */
  messages: string[];
  setResponse(method: string, path: string, res: HttpResponse): void;
  /** Bu istek alınır ama asla yanıtlanmaz (zaman aşımı testleri). */
  hang(method: string, path: string): void;
  stop(): Promise<void>;
}

export async function startFakeLcuServer(opts: { token: string }): Promise<FakeLcuServer> {
  const expectedAuth = `Basic ${Buffer.from(`riot:${opts.token}`).toString('base64')}`;
  const pems = await generate([{ name: 'commonName', value: '127.0.0.1' }], {
    extensions: [{ name: 'subjectAltName', altNames: [{ type: 7, ip: '127.0.0.1' }] }],
  });

  const requests: FakeLcuServer['requests'] = [];
  const messages: string[] = [];
  const responses = new Map<string, HttpResponse>();
  const sockets = new Set<WebSocket>();
  const hanging = new Set<string>();

  const server: Server = createServer({ key: pems.private, cert: pems.cert }, (req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      if (req.headers.authorization !== expectedAuth) {
        res.writeHead(401).end();
        return;
      }
      const text = Buffer.concat(chunks).toString('utf8');
      const method = req.method ?? 'GET';
      const path = req.url ?? '/';
      requests.push({ method, path, body: text === '' ? undefined : JSON.parse(text) });
      if (hanging.has(`${method} ${path}`)) return;
      const preset = responses.get(`${method} ${path}`);
      if (!preset) {
        res.writeHead(404).end();
        return;
      }
      if (preset.body === undefined) {
        res.writeHead(preset.status).end();
      } else if (typeof preset.body === 'string') {
        res.writeHead(preset.status, { 'Content-Type': 'text/plain' }).end(preset.body);
      } else {
        res
          .writeHead(preset.status, { 'Content-Type': 'application/json' })
          .end(JSON.stringify(preset.body));
      }
    });
  });

  const wss = new WebSocketServer({
    server,
    verifyClient: (info: { req: { headers: { authorization?: string } } }) =>
      info.req.headers.authorization === expectedAuth,
  });
  wss.on('connection', (ws) => {
    sockets.add(ws);
    ws.on('close', () => sockets.delete(ws));
    ws.on('message', (data) => messages.push(data.toString()));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;

  const broadcast = (text: string): void => {
    for (const ws of sockets) ws.send(text);
  };

  return {
    port,
    requests,
    messages,
    push: (e) => broadcast(JSON.stringify([8, 'OnJsonApiEvent', e])),
    pushRaw: broadcast,
    closeSockets: () => {
      for (const ws of sockets) ws.close();
    },
    setResponse: (method, path, res) => {
      responses.set(`${method} ${path}`, res);
    },
    hang: (method, path) => {
      hanging.add(`${method} ${path}`);
    },
    stop: async () => {
      for (const ws of sockets) ws.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
