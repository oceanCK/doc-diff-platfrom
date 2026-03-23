import json
from contextlib import asynccontextmanager
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Query
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from fastapi.requests import Request
from jose import JWTError, jwt
from database import init_db, SessionLocal
from models import User
from routers import auth, files, comments, local_diff
from websocket_manager import manager
from config import JWT_SECRET, JWT_ALGORITHM

@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield

app = FastAPI(title="文本Diff平台", lifespan=lifespan)

app.mount("/static", StaticFiles(directory="static"), name="static")
templates = Jinja2Templates(directory="templates")

app.include_router(auth.router)
app.include_router(files.router)
app.include_router(comments.router)
app.include_router(local_diff.router)

# 页面路由
@app.get("/")
def index(request: Request):
    # 默认显示本地 diff 页面
    return templates.TemplateResponse("local_diff.html", {"request": request})

@app.get("/svn")
def svn_page(request: Request):
    # SVN 模式页面
    return templates.TemplateResponse("index.html", {"request": request})

@app.get("/login")
def login_page(request: Request):
    return templates.TemplateResponse("login.html", {"request": request})

@app.get("/diff")
def diff_page(request: Request, path: str = "", r1: str = "", r2: str = ""):
    return templates.TemplateResponse("diff.html", {"request": request, "path": path, "r1": r1, "r2": r2})

@app.get("/.well-known/appspecific/com.chrome.devtools.json")
def chrome_devtools():
    return {"message": "Not available"}

# WebSocket 端点
@app.websocket("/ws/{room_id}")
async def websocket_endpoint(ws: WebSocket, room_id: str, token: str = Query(...)):
    # 验证 JWT
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = int(payload.get("sub"))
    except (JWTError, ValueError, TypeError):
        await ws.close(code=4001)
        return

    db = SessionLocal()
    try:
        user = db.get(User, user_id)
        if not user:
            await ws.close(code=4001)
            return
        user_info = {"user_id": user.id, "username": user.username}
    finally:
        db.close()

    await manager.connect(room_id, ws, user_info)
    try:
        while True:
            data = await ws.receive_text()
            try:
                msg = json.loads(data)
            except json.JSONDecodeError:
                continue
            if msg.get("event") == "ping":
                await ws.send_text(json.dumps({"event": "pong"}))
    except WebSocketDisconnect:
        left = manager.disconnect(room_id, ws)
        if left:
            await manager.broadcast(room_id, {"event": "user_left", "data": left})
