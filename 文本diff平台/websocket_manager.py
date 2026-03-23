import json
from fastapi import WebSocket, WebSocketDisconnect

class ConnectionManager:
    def __init__(self):
        # {room_id: [(websocket, user_info)]}
        self.rooms: dict[str, list[tuple[WebSocket, dict]]] = {}

    async def connect(self, room_id: str, ws: WebSocket, user_info: dict):
        await ws.accept()
        if room_id not in self.rooms:
            self.rooms[room_id] = []
        self.rooms[room_id].append((ws, user_info))

        # 下发当前在线用户列表
        online = [u for _, u in self.rooms[room_id]]
        await ws.send_text(json.dumps({"event": "online_users", "data": online}))

        # 广播新用户加入
        await self.broadcast(room_id, {"event": "user_joined", "data": user_info}, exclude=ws)

    def disconnect(self, room_id: str, ws: WebSocket):
        if room_id not in self.rooms:
            return None
        remaining = []
        left_user = None
        for w, u in self.rooms[room_id]:
            if w == ws:
                left_user = u
            else:
                remaining.append((w, u))
        if remaining:
            self.rooms[room_id] = remaining
        else:
            del self.rooms[room_id]
        return left_user

    async def broadcast(self, room_id: str, message: dict, exclude: WebSocket = None):
        if room_id not in self.rooms:
            return
        dead = []
        for ws, u in self.rooms[room_id]:
            if ws == exclude:
                continue
            try:
                await ws.send_text(json.dumps(message, default=str))
            except Exception:
                dead.append(ws)
        # 清理断开的连接
        self.rooms[room_id] = [(w, u) for w, u in self.rooms[room_id] if w not in dead]

manager = ConnectionManager()
