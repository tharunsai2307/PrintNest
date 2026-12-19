import type { WebSocket } from 'ws';
import type { UserRole } from '@quickxerox/shared';

interface ConnectedClient {
  socket: WebSocket;
  userId: string;
  role: UserRole;
}

export interface WsNotificationEvent {
  type: 'APPLICATION_SUBMITTED' | 'APPLICATION_STATUS_CHANGED' | 'ORDER_CREATED';
  applicationId?: string;
  orderId?: string;
  shopId: string;
  status: string;
  timestamp: string;
}

class WebSocketHub {
  private clients = new Set<ConnectedClient>();

  register(socket: WebSocket, userId: string, role: UserRole): void {
    const client: ConnectedClient = { socket, userId, role };
    this.clients.add(client);

    socket.on('close', () => {
      this.clients.delete(client);
    });

    socket.on('error', () => {
      this.clients.delete(client);
    });
  }

  notifyAdmins(event: WsNotificationEvent): void {
    const payload = JSON.stringify(event);
    for (const client of this.clients) {
      if (client.role === 'PLATFORM_ADMIN' && client.socket.readyState === 1) {
        client.socket.send(payload);
      }
    }
  }

  notifyUser(userId: string, event: WsNotificationEvent): void {
    const payload = JSON.stringify(event);
    for (const client of this.clients) {
      if (client.userId === userId && client.socket.readyState === 1) {
        client.socket.send(payload);
      }
    }
  }
}

export const wsHub = new WebSocketHub();
