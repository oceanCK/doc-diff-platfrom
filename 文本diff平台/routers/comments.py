import json
import asyncio
import base64
from fastapi import APIRouter, Depends, HTTPException, Query, BackgroundTasks
from fastapi.encoders import jsonable_encoder
from sqlalchemy.orm import Session, joinedload
from models import Comment, Reply
from schemas import CommentCreate, CommentOut, ReplyCreate, ReplyOut
from dependencies import get_db, get_current_user

router = APIRouter(prefix="/comments", tags=["comments"])

def _room_id(file_path: str, r1: str, r2: str) -> str:
    raw = f"{file_path}|{r1}|{r2}"
    return base64.b64encode(raw.encode()).decode().replace("+", "").replace("/", "").replace("=", "")

async def _broadcast(room_id: str, message: dict):
    from websocket_manager import manager
    await manager.broadcast(room_id, message)

@router.post("/", response_model=CommentOut)
def create_comment(body: CommentCreate, background_tasks: BackgroundTasks, db: Session = Depends(get_db), user=Depends(get_current_user)):
    comment = Comment(
        file_path=body.file_path,
        revision_r1=body.r1,
        revision_r2=body.r2,
        line_start=body.line_start,
        line_end=body.line_end,
        selected_text=body.selected_text,
        content=body.content,
        author_id=user.id,
    )
    db.add(comment)
    db.commit()
    db.refresh(comment)
    comment = db.query(Comment).options(
        joinedload(Comment.author), joinedload(Comment.replies).joinedload(Reply.author)
    ).filter(Comment.id == comment.id).first()
    room_id = _room_id(body.file_path, body.r1, body.r2)
    background_tasks.add_task(_broadcast, room_id, {"event": "new_comment", "data": jsonable_encoder(comment)})
    return comment

@router.get("/", response_model=list[CommentOut])
def list_comments(
    file_path: str = Query(...),
    r1: str = Query(...),
    r2: str = Query(...),
    db: Session = Depends(get_db),
):
    """获取评论列表（无需登录）"""
    return (
        db.query(Comment)
        .options(joinedload(Comment.author), joinedload(Comment.replies).joinedload(Reply.author))
        .filter(Comment.file_path == file_path, Comment.revision_r1 == r1, Comment.revision_r2 == r2)
        .order_by(Comment.created_at)
        .all()
    )

@router.post("/{comment_id}/replies", response_model=ReplyOut)
def create_reply(comment_id: int, body: ReplyCreate, background_tasks: BackgroundTasks, db: Session = Depends(get_db), user=Depends(get_current_user)):
    comment = db.get(Comment, comment_id)
    if not comment:
        raise HTTPException(status_code=404, detail="评论不存在")
    reply = Reply(comment_id=comment_id, content=body.content, author_id=user.id)
    db.add(reply)
    db.commit()
    db.refresh(reply)
    reply = db.query(Reply).options(joinedload(Reply.author)).filter(Reply.id == reply.id).first()
    room_id = _room_id(comment.file_path, comment.revision_r1, comment.revision_r2)
    background_tasks.add_task(_broadcast, room_id, {"event": "new_reply", "data": {"comment_id": comment_id, "reply": jsonable_encoder(reply)}})
    return reply

@router.get("/{comment_id}/replies", response_model=list[ReplyOut])
def list_replies(comment_id: int, db: Session = Depends(get_db)):
    """获取回复列表（无需登录）"""
    return (
        db.query(Reply)
        .options(joinedload(Reply.author))
        .filter(Reply.comment_id == comment_id)
        .order_by(Reply.created_at)
        .all()
    )

@router.patch("/{comment_id}/resolve")
def resolve_comment(comment_id: int, db: Session = Depends(get_db), user=Depends(get_current_user)):
    comment = db.get(Comment, comment_id)
    if not comment:
        raise HTTPException(status_code=404, detail="评论不存在")
    if comment.author_id != user.id:
        raise HTTPException(status_code=403, detail="无权操作")
    comment.is_resolved = not comment.is_resolved
    db.commit()
    return {"is_resolved": comment.is_resolved}
