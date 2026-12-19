import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { CLIENT_EVENTS, SIM_EVENTS, parseTopic, topic } from '@cockpit/protocol';
import type { AlertPayload, Command, CommandAck, PublishMessage } from '@cockpit/protocol';
import type { BugRegistry } from '../bugs/registry.js';
import type { FaultController } from '../control/faults.js';
import type { RetainedStore } from './retained.js';

export interface SocketDeps {
  simSharedSecret: string;
  corsOrigin: string[];
  retained: RetainedStore;
  onCommand: (cmd: Command) => Promise<CommandAck>;
  onSimStatus: (connected: boolean) => void;
  onDroneAlert?: (deviceId: string, alert: AlertPayload) => void;
  /** Set after construction so the controller can kick sockets through the hub. */
  faults?: () => FaultController | undefined;
  bugs?: () => BugRegistry | undefined;
}

export interface SocketHub {
  io: Server;
  publish: (msg: PublishMessage) => void;
  kickClients: () => void;
  kickSimulator: () => void;
}

export function attachSocket(httpServer: HttpServer, deps: SocketDeps): SocketHub {
  const origin = deps.corsOrigin.includes('*') ? '*' : deps.corsOrigin;
  const io = new Server(httpServer, { cors: { origin } });

  const faults = () => deps.faults?.();

  const rewriteForActiveBugs = (msg: PublishMessage): PublishMessage => {
    const bugReg = deps.bugs?.();
    if (!bugReg?.isActive('BUG-03')) return msg;
    const parsed = parseTopic(msg.topic);
    if (!parsed || parsed.attribute !== 'global_position') return msg;
    if (parsed.deviceId === 'drone-1') {
      return { topic: topic(parsed.orgId, 'drone-2', 'global_position'), payload: msg.payload };
    }
    if (parsed.deviceId === 'drone-2') {
      return { topic: topic(parsed.orgId, 'drone-1', 'global_position'), payload: msg.payload };
    }
    return msg;
  };

  const publish = (rawMsg: PublishMessage) => {
    const f = faults();
    if (f?.shouldDrop(rawMsg.topic)) return;
    const msg = rewriteForActiveBugs(rawMsg);
    if (!msg.topic.endsWith('/alerts')) deps.retained.set(msg.topic, msg.payload);
    const emit = () => io.of('/').to(msg.topic).emit(msg.topic, msg.payload);
    const delay = f?.delayFor() ?? 0;
    if (delay > 0) setTimeout(emit, delay);
    else emit();
  };

  io.of('/').use((_socket, next) => {
    if (faults()?.socketRefused()) return next(new Error('unavailable'));
    next();
  });

  io.of('/').on('connection', (socket) => {
    socket.on(CLIENT_EVENTS.SUBSCRIBE, ({ topic }: { topic: string }) => {
      if (typeof topic !== 'string') return;
      socket.join(topic);
      const last = deps.retained.get(topic);
      if (last !== undefined) socket.emit(topic, last);
    });

    socket.on(CLIENT_EVENTS.UNSUBSCRIBE, ({ topic }: { topic: string }) => {
      if (typeof topic === 'string') socket.leave(topic);
    });

    socket.on(CLIENT_EVENTS.COMMAND, async (cmd: Command, ack?: (a: CommandAck) => void) => {
      const reply = (a: CommandAck) => ack?.(a);
      if (!cmd || typeof cmd.deviceId !== 'string' || typeof cmd.type !== 'string') {
        return reply({ ok: false, error: 'invalid command' });
      }
      reply(await deps.onCommand(cmd));
    });
  });

  const sim = io.of('/sim');
  sim.use((socket, next) => {
    if (socket.handshake.auth?.secret !== deps.simSharedSecret) return next(new Error('unauthorized'));
    if (faults()?.simRefused()) return next(new Error('unavailable'));
    next();
  });
  sim.on('connection', (socket) => {
    deps.onSimStatus(true);
    socket.on(SIM_EVENTS.PUBLISH, (msg: PublishMessage) => {
      if (msg && typeof msg.topic === 'string') {
        publish(msg);
        if (deps.onDroneAlert) {
          const parsed = parseTopic(msg.topic);
          if (parsed && parsed.attribute === 'alerts' && msg.payload) {
            deps.onDroneAlert(parsed.deviceId, msg.payload as AlertPayload);
          }
        }
      }
    });
    socket.on('disconnect', () => deps.onSimStatus(sim.sockets.size > 0));
  });

  return {
    io,
    publish,
    kickClients: () => io.of('/').disconnectSockets(true),
    kickSimulator: () => sim.disconnectSockets(true),
  };
}
