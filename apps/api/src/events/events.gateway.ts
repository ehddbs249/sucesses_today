import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';

/** 클라이언트가 받는 이벤트. 내용 없이 "다시 불러오라"는 신호만 보낸다. */
export type SyncEvent =
  | 'tasks.changed'
  | 'categories.changed'
  | 'tags.changed'
  | 'goals.changed'
  | 'habits.changed'
  | 'notes.changed'
  | 'journals.changed'
  | 'account.deleted';

const room = (userId: string) => `user:${userId}`;

/**
 * 같은 사용자의 모든 기기(소켓)를 한 방에 모아, 데이터가 바뀌면 다른 기기에 알린다.
 * 접속 시 access 토큰으로 인증한다.
 */
@WebSocketGateway({ cors: { origin: true } })
export class EventsGateway implements OnGatewayConnection {
  private readonly logger = new Logger(EventsGateway.name);

  @WebSocketServer()
  private server!: Server;

  constructor(private readonly jwt: JwtService) {}

  async handleConnection(client: Socket) {
    const token: unknown = client.handshake.auth?.token;
    try {
      if (typeof token !== 'string') throw new Error('missing token');
      const payload = await this.jwt.verifyAsync<{ sub: string }>(token);
      await client.join(room(payload.sub));
    } catch {
      client.emit('unauthorized');
      client.disconnect(true);
    }
  }

  emit(userId: string, event: SyncEvent) {
    // 테스트 등에서 게이트웨이가 초기화되지 않았을 때도 API 동작에는 영향이 없게 한다.
    if (!this.server) return this.logger.warn(`socket server not ready, dropped ${event}`);
    this.server.to(room(userId)).emit(event);
  }
}
