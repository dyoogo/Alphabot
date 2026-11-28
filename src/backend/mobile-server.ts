import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { z } from "zod";
import type { AudioStatus, AudioTranscription } from "../shared/audio";
import type {
  BotSummary,
  ConversationSnapshot,
  MobilePairInput,
  MobileStatus,
  ProjectSummary,
  ProjectWorkSnapshot,
  QueueSnapshot,
} from "../shared/ipc";

export interface MobileBackend {
  webhook?: (
    jobId: string,
    headers: Record<string, string | undefined>,
    body: Buffer,
  ) => Promise<unknown>;
  audioStatus?: () => Promise<AudioStatus>;
  transcribe?: (bytes: Uint8Array, signal: AbortSignal) => Promise<AudioTranscription>;
  downloadApk?: () => Promise<Buffer>;
  projects: () => ProjectSummary[];
  bots: () => BotSummary[];
  work: (projectId: string) => ProjectWorkSnapshot;
  queue: (botId: string) => QueueSnapshot;
  conversation: (botId: string) => Promise<ConversationSnapshot>;
  send: (botId: string, text: string, key: string, authorized: () => boolean) => Promise<unknown>;
}
type Device = MobileStatus["devices"][number] & {
  hash: string;
  expires: number;
  requests: Map<string, { digest: string; promise: Promise<unknown> }>;
  audio?: Map<string, { digest: string; controller: AbortController; promise: Promise<unknown> }>;
};
const PORT = 32145;
const pairSchema = z
  .object({ code: z.string().length(48), name: z.string().trim().min(1).max(80) })
  .strict();
const sendSchema = z
  .object({
    botId: z.string().min(1).max(200),
    text: z.string().trim().min(1).max(12000),
    requestId: z.string().uuid(),
  })
  .strict();
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
export class MobileServer {
  #server: Server | null = null;
  #origin: string | null = null;
  #port: number | null = null;
  #devices: Device[] = [];
  #pair: { hash: string; expires: number; projectIds: string[]; canSend: boolean } | null = null;
  #window = 0;
  #hits = 0;
  #webhookWindow = 0;
  #webhookHits = 0;
  #sessions = new Map<string, { window: number; hits: number }>();
  constructor(
    readonly backend: MobileBackend,
    readonly port = PORT,
  ) {}
  status(): MobileStatus {
    return {
      running: Boolean(this.#server),
      port: this.#port,
      origin: this.#origin,
      devices: this.#devices
        .filter((d) => d.expires > Date.now())
        .map(({ id, name, pairedAt, canSend, projectIds }) => ({
          id,
          name,
          pairedAt,
          canSend,
          projectIds: [...projectIds],
        })),
    };
  }
  async start(origin: string) {
    const url = new URL(origin);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      !(
        url.hostname.endsWith(".ts.net") ||
        /^[a-z0-9]+(?:-[a-z0-9]+)*\.trycloudflare\.com$/.test(url.hostname)
      )
    )
      throw Error(
        "Use the generated relay HTTPS address or your private Tailscale address, without a path.",
      );
    if (this.#server) {
      if (this.#origin === url.origin) return this.status();
      throw Error("Stop mobile access before changing its address.");
    }
    const server = createServer((request, response) => {
      void this.#handle(request, response).catch(() => {
        if (!response.headersSent)
          this.#json(response, 400, {
            error: "Request refused. Check pairing, permissions and input.",
          });
        else response.destroy();
      });
    });
    server.maxConnections = 20;
    server.requestTimeout = 120000;
    server.headersTimeout = 10000;
    server.keepAliveTimeout = 2000;
    server.maxHeadersCount = 30;
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.port, "127.0.0.1", () => {
        server.off("error", reject);
        resolve();
      });
    });
    this.#server = server;
    this.#origin = url.origin;
    this.#port = (server.address() as { port: number }).port;
    return this.status();
  }
  pair(input: MobilePairInput) {
    if (!this.#origin || !this.#server) throw Error("Start mobile access first.");
    if (
      !Array.isArray(input.projectIds) ||
      !input.projectIds.length ||
      input.projectIds.length > 200 ||
      new Set(input.projectIds).size !== input.projectIds.length ||
      input.projectIds.some((id) => !this.backend.projects().some((p) => p.id === id)) ||
      typeof input.canSend !== "boolean"
    )
      throw Error("Select existing projects and a message permission.");
    const code = randomBytes(24).toString("hex"),
      expires = Date.now() + 5 * 60 * 1000;
    this.#pair = {
      hash: hash(code),
      expires,
      projectIds: [...input.projectIds],
      canSend: input.canSend,
    };
    return { url: `${this.#origin}/#pair=${code}`, expiresAt: new Date(expires).toISOString() };
  }
  revoke(deviceId: string) {
    for (const item of this.#devices.find((d) => d.id === deviceId)?.audio?.values() ?? [])
      item.controller.abort();
    this.#devices = this.#devices.filter((d) => d.id !== deviceId);
    this.#sessions.delete(deviceId);
    return this.status();
  }
  async stop() {
    const server = this.#server;
    this.#server = null;
    this.#origin = null;
    this.#port = null;
    this.#pair = null;
    const audio = this.#devices.flatMap((d) => [...(d.audio?.values() ?? [])]);
    for (const item of audio) item.controller.abort();
    this.#devices = [];
    this.#sessions.clear();
    this.#hits = 0;
    this.#window = 0;
    if (server)
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    await Promise.allSettled(audio.map((item) => item.promise));
    return this.status();
  }
  #json(response: ServerResponse, status: number, value: unknown) {
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(value));
  }
  async #body(request: IncomingMessage) {
    if (request.headers["content-type"] !== "application/json") throw Error("JSON required");
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      size += chunk.length;
      if (size > 64000) throw Error("Body limit");
      chunks.push(Buffer.from(chunk));
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  }
  #device(request: IncomingMessage) {
    const token = /\balpha_mobile=([a-f0-9]{64})(?:;|$)/.exec(request.headers.cookie ?? "")?.[1];
    if (!token) return null;
    return this.#devices.find((d) => d.expires > Date.now() && d.hash === hash(token)) ?? null;
  }
  #allowedBot(device: Device, id: string) {
    return this.backend
      .bots()
      .find(
        (bot) =>
          bot.id === id &&
          bot.projectId &&
          device.projectIds.includes(bot.projectId) &&
          this.backend.projects().some((p) => p.id === bot.projectId),
      );
  }
  async #handle(request: IncomingMessage, response: ServerResponse) {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Frame-Options", "DENY");
    const publicHost = this.#origin ? new URL(this.#origin).host : "";
    if (
      !this.#server ||
      ![publicHost, `127.0.0.1:${this.#port}`].includes(request.headers.host ?? "") ||
      (request.headers.origin && request.headers.origin !== this.#origin) ||
      request.headers["sec-fetch-site"] === "cross-site"
    )
      return this.#json(response, 403, { error: "Origin refused" });
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (request.method === "GET" && url.pathname === "/") {
      const nonce = randomBytes(16).toString("hex");
      response.setHeader(
        "Content-Security-Policy",
        `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`,
      );
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(mobilePage(nonce));
      return;
    }
    if (
      request.method === "POST" &&
      /^\/hooks\/job-[a-f0-9-]{36}$/.test(url.pathname) &&
      this.backend.webhook
    ) {
      if (Date.now() - this.#webhookWindow > 60000) {
        this.#webhookWindow = Date.now();
        this.#webhookHits = 0;
      }
      if (++this.#webhookHits > 30)
        return this.#json(response, 429, { error: "Webhook rate limit" });
      let size = 0;
      const chunks: Buffer[] = [];
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 64000) throw Error("Webhook body limit");
        chunks.push(Buffer.from(chunk));
      }
      const headers = Object.fromEntries(
        Object.entries(request.headers).filter(
          (pair): pair is [string, string] => typeof pair[1] === "string",
        ),
      );
      return this.#json(
        response,
        202,
        await this.backend.webhook(url.pathname.slice(7), headers, Buffer.concat(chunks)),
      );
    }
    if (request.method === "POST" && request.headers.origin !== this.#origin)
      return this.#json(response, 403, { error: "Origin required" });
    if (request.method === "POST" && url.pathname === "/pair") {
      const now = Date.now();
      if (now - this.#window > 60000) {
        this.#window = now;
        this.#hits = 0;
      }
      if (++this.#hits > 8)
        return this.#json(response, 429, { error: "Wait a minute before pairing again" });
      const input = pairSchema.parse(await this.#body(request)),
        pending = this.#pair;
      if (
        !pending ||
        pending.expires < now ||
        !timingSafeEqual(Buffer.from(pending.hash, "hex"), Buffer.from(hash(input.code), "hex"))
      )
        return this.#json(response, 401, { error: "Pairing link expired or invalid" });
      if (this.#devices.filter((d) => d.expires > now).length >= 8)
        return this.#json(response, 409, { error: "Device limit reached" });
      const token = randomBytes(32).toString("hex");
      const device: Device = {
        id: randomBytes(12).toString("hex"),
        name: input.name,
        pairedAt: new Date().toISOString(),
        projectIds: pending.projectIds,
        canSend: pending.canSend,
        hash: hash(token),
        expires: now + 12 * 60 * 60 * 1000,
        requests: new Map(),
      };
      this.#devices.push(device);
      this.#pair = null;
      response.setHeader(
        "Set-Cookie",
        `alpha_mobile=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=43200`,
      );
      return this.#json(response, 200, { paired: true });
    }
    if (request.method === "GET" && url.pathname === "/app.apk") {
      if (!this.backend.downloadApk)
        return this.#json(response, 404, { error: "Android package unavailable" });
      const apk = await this.backend.downloadApk();
      if (apk.length > 20 * 1024 * 1024 || apk.subarray(0, 2).toString() !== "PK")
        throw Error("Invalid Android package");
      response.writeHead(200, {
        "Content-Type": "application/vnd.android.package-archive",
        "Content-Disposition": "attachment; filename=AlphaStudio-Mobile-preview.apk",
      });
      response.end(apk);
      return;
    }
    const device = this.#device(request);
    if (!device)
      return this.#json(response, 401, { error: "Pareie este celular novamente pelo app no PC." });
    const bucket = this.#sessions.get(device.id) ?? { window: Date.now(), hits: 0 };
    if (Date.now() - bucket.window > 60000) {
      bucket.window = Date.now();
      bucket.hits = 0;
    }
    this.#sessions.set(device.id, bucket);
    if (++bucket.hits > 90) return this.#json(response, 429, { error: "Too many requests" });
    if (request.method === "GET" && url.pathname === "/audio-status") {
      if (!device.canSend || !this.backend.audioStatus)
        return this.#json(response, 403, { error: "Transcrição indisponível nesta sessão." });
      return this.#json(response, 200, await this.backend.audioStatus());
    }
    if (request.method === "POST" && url.pathname === "/audio") {
      const botId = z.string().min(1).max(200).parse(request.headers["x-alpha-bot"]);
      const requestId = z.string().uuid().parse(request.headers["x-alpha-request"]);
      const authorized = () =>
        this.#devices.includes(device) &&
        device.expires > Date.now() &&
        device.canSend &&
        Boolean(this.#allowedBot(device, botId));
      if (!authorized() || !this.backend.transcribe)
        return this.#json(response, 403, { error: "Gravação não permitida para este agente." });
      if (request.headers["content-type"] !== "audio/wav")
        return this.#json(response, 415, { error: "Envie áudio WAV PCM mono de 16 kHz." });
      let size = 0;
      const chunks: Buffer[] = [];
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 2_880_256) throw Error("Audio body limit");
        chunks.push(Buffer.from(chunk));
      }
      if (!authorized()) return this.#json(response, 403, { error: "Acesso revogado." });
      const bytes = Buffer.concat(chunks);
      const digest = createHash("sha256").update(botId).update(bytes).digest("hex");
      device.audio ??= new Map();
      const previous = device.audio.get(requestId);
      if (previous && previous.digest !== digest)
        return this.#json(response, 409, { error: "Identificador já usado por outra gravação." });
      if (!previous && device.audio.size >= 10)
        return this.#json(response, 429, {
          error: "Limite de áudios da sessão atingido. Pareie novamente.",
        });
      if (previous) return this.#json(response, 200, await previous.promise);
      const controller = new AbortController();
      const abort = () => {
        if (!response.writableEnded) controller.abort();
      };
      response.once("close", abort);
      const transcribe = this.backend.transcribe;
      const promise = (async () => {
        try {
          const result = await transcribe(bytes, controller.signal);
          if (!authorized() || controller.signal.aborted) throw Error("Revoked");
          const transcript = result.transcript.trim();
          if (!transcript || transcript.length > 12000) throw Error("Transcript limit");
          return { transcript, seconds: result.seconds };
        } catch {
          throw Error("Não foi possível transcrever. Confira o PC e grave novamente.");
        } finally {
          response.off("close", abort);
        }
      })();
      device.audio.set(requestId, { digest, controller, promise });
      return this.#json(response, 200, await promise);
    }
    if (request.method === "GET" && url.pathname === "/state") {
      const projects = this.backend
        .projects()
        .filter((p) => device.projectIds.includes(p.id))
        .map((p) => ({ id: p.id, name: p.name }));
      const bots = this.backend
        .bots()
        .filter((b) => projects.some((p) => p.id === b.projectId))
        .map((b) => ({
          id: b.id,
          name: b.name,
          projectId: b.projectId,
          role: b.role,
          model: b.model,
          reasoningEffort: b.reasoningEffort,
          reportsTo: b.reportsTo,
          queue: this.backend
            .queue(b.id)
            .deliveries.filter((d) => ["queued", "starting", "running"].includes(d.status))
            .map((d) => ({ id: d.id, status: d.status, position: d.position })),
        }));
      const work = projects.map((p) => ({
        projectId: p.id,
        tasks: this.backend
          .work(p.id)
          .tasks.slice(0, 30)
          .map((t) => ({
            id: t.id,
            objective: t.objective,
            status: t.status,
            assigneeId: t.assigneeId,
            reviewerId: t.reviewerId,
            result: t.result,
            criteria: t.criteria,
            evidence: t.evidence,
            review: t.review,
            attempts: t.attempts.map((a) => ({
              number: a.number,
              model: a.model,
              effort: a.effort,
              reason: a.reason,
            })),
            maxAttempts: t.maxAttempts,
          })),
      }));
      return this.#json(response, 200, { projects, bots, work, canSend: device.canSend });
    }
    if (request.method === "GET" && url.pathname === "/conversation") {
      const id = url.searchParams.get("botId") ?? "";
      if (!this.#allowedBot(device, id))
        return this.#json(response, 403, { error: "Project is not shared with this device" });
      const snapshot = await this.backend.conversation(id);
      if (!this.#devices.includes(device) || !this.#allowedBot(device, id))
        return this.#json(response, 403, { error: "Access revoked" });
      return this.#json(response, 200, {
        active: Boolean(snapshot.activeTurnId),
        messages: snapshot.messages.slice(-100).map((m) => ({
          id: m.id,
          author: m.author,
          text: m.text.slice(0, 12000),
          status: m.status,
          createdAt: m.createdAt,
        })),
      });
    }
    if (request.method === "POST" && url.pathname === "/send") {
      const input = sendSchema.parse(await this.#body(request));
      if (
        !this.#devices.includes(device) ||
        !device.canSend ||
        !this.#allowedBot(device, input.botId)
      )
        return this.#json(response, 403, { error: "Message sending is not permitted" });
      const digest = hash(JSON.stringify([input.botId, input.text]));
      const old = device.requests.get(input.requestId);
      if (old && old.digest !== digest)
        return this.#json(response, 409, { error: "Request id already used" });
      if (!old && device.requests.size >= 200)
        return this.#json(response, 429, { error: "Session message limit reached; pair again" });
      if (old) return this.#json(response, 200, await old.promise);
      const promise = this.backend.send(
        input.botId,
        input.text,
        `mobile:${device.id}:${input.requestId}`,
        () =>
          this.#devices.includes(device) &&
          device.expires > Date.now() &&
          device.canSend &&
          Boolean(this.#allowedBot(device, input.botId)),
      );
      device.requests.set(input.requestId, { digest, promise });
      return this.#json(response, 200, await promise);
    }
    return this.#json(response, 404, { error: "Not found" });
  }
}
function mobilePage(nonce: string) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#171923"><title>Alpha Studio · Celular</title><style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;background:#10121a;color:#eef0ff;font:15px system-ui}header{position:sticky;top:0;padding:16px 20px;background:#1a1d2a;border-bottom:1px solid #34384e;z-index:2}h1{font-size:19px;margin:0}small{color:#aeb6d0}main{max-width:760px;margin:auto;padding:14px;padding-bottom:170px}button,select,textarea{font:inherit;color:inherit;background:#24283b;border:1px solid #444c68;border-radius:12px;padding:12px}button{cursor:pointer}button:disabled{opacity:.5}select{width:100%;margin-bottom:10px}article,section{background:#1c2030;padding:14px;border-radius:16px;margin:12px 0;overflow-wrap:anywhere}article[data-author=user]{margin-left:25px;background:#343057}p{white-space:pre-wrap;line-height:1.55}textarea{width:100%;min-height:75px}form{position:fixed;bottom:0;left:0;right:0;max-width:760px;margin:auto;background:#171b29;padding:12px;padding-bottom:max(12px,env(safe-area-inset-bottom));display:grid;gap:8px}#error{color:#ffc3c9;white-space:pre-wrap}#connection{display:block;margin-top:5px}.task{border-left:3px solid #a89be8}summary{cursor:pointer;padding:8px}a{color:#bfb1ff}</style></head><body><header><h1>Alpha Studio <small>· Celular</small></h1><small id="connection" role="status">Conectando ao seu PC…</small></header><main><p><a href="/app.apk">Baixar APK Android do Alpha Studio</a></p><p id="error" role="alert"></p><select id="projects" aria-label="Projeto"></select><select id="bots" aria-label="Agente"></select><details><summary>Tarefas e decisões do projeto</summary><div id="tasks"></div></details><div id="messages"></div></main><form id="composer"><textarea id="text" aria-label="Mensagem" placeholder="Mensagem para o agente…" maxlength="12000"></textarea><button id="send">Enviar mensagem</button><small>Usa o modelo e os limites configurados no PC. O PC precisa estar ligado.</small></form><script nonce="${nonce}">
const el=id=>document.getElementById(id);let state=null,busy=false,last='',pendingSend=null,sendError='';
async function api(path,body){const response=await fetch(path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,credentials:'same-origin'});const data=await response.json();if(!response.ok)throw Error(data.error||'Falha na conexão');return data}
function node(tag,text){const n=document.createElement(tag);n.textContent=text;return n}
function options(id,items,previous){el(id).replaceChildren(...items.map(i=>{const n=node('option',i.name);n.value=i.id;return n}));if(items.some(i=>i.id===previous))el(id).value=previous}
function team(){const previous=el('bots').value;options('bots',state.bots.filter(b=>b.projectId===el('projects').value).sort((a,b)=>Number(Boolean(a.reportsTo))-Number(Boolean(b.reportsTo))),previous);const data=state.work.find(w=>w.projectId===el('projects').value);el('tasks').replaceChildren(...(data?.tasks||[]).map(t=>{const n=node('section','');n.className='task';n.append(node('strong',t.objective),node('p',({planned:'Planejada',queued:'Delegada',review:'Aguardando revisão',accepted:'Aceite registrado',blocked:'Precisa de correção',cancelled:'Cancelada'}[t.status]||t.status)+' · '+t.attempts.length+'/'+t.maxAttempts+' envios'));for(const a of t.attempts)n.append(node('small',a.model+' · '+({low:'Baixo',medium:'Médio',high:'Alto',xhigh:'Muito alto'}[a.effort]||a.effort)+' · '+a.reason));if(t.result)n.append(node('p','Resultado informado: '+t.result));if(t.review)n.append(node('p','Revisão: '+t.review));return n}));}
async function chat(){const id=el('bots').value;if(!id){el('messages').replaceChildren();return}const data=await api('/conversation?botId='+encodeURIComponent(id));if(el('bots').value!==id)return;const key=JSON.stringify(data);if(key!==last){last=key;el('messages').replaceChildren(...data.messages.map(m=>{const n=node('article','');n.dataset.author=m.author;n.append(node('small',m.author==='user'?'Você':m.author==='assistant'?'Agente':m.author),node('p',m.text));return n}));}el('connection').textContent=data.active?'Agente trabalhando · conexão ativa':'Conexão ativa com seu PC';}
async function refresh(){if(busy||document.hidden)return;try{const previous=el('projects').value;state=await api('/state');options('projects',state.projects,previous);team();el('send').disabled=!state.canSend||!el('bots').value;el('text').disabled=!state.canSend;el('error').textContent=sendError;await chat()}catch(e){el('connection').textContent='Sem conexão';el('error').textContent=e.message}}
el('projects').onchange=()=>{team();chat().catch(e=>el('error').textContent=e.message)};el('bots').onchange=()=>chat().catch(e=>el('error').textContent=e.message);
el('composer').onsubmit=async event=>{event.preventDefault();if(busy||!el('text').value.trim())return;busy=true;el('send').disabled=true;const text=el('text').value;const botId=el('bots').value;if(!pendingSend||pendingSend.text!==text||pendingSend.botId!==botId)pendingSend={text,botId,requestId:crypto.randomUUID()};const requestId=pendingSend.requestId;try{await api('/send',{botId,text,requestId});pendingSend=null;sendError='';if(el('text').value===text)el('text').value='';}catch(e){sendError=e.message;el('error').textContent=e.message}finally{busy=false;await refresh()}};
(async()=>{const pair=new URLSearchParams(location.hash.slice(1)).get('pair');history.replaceState(null,'',location.pathname);try{if(pair)await api('/pair',{code:pair,name:'Celular'});await refresh()}catch(e){el('error').textContent=e.message}})();setInterval(refresh,5000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
</script></body></html>`;
}
