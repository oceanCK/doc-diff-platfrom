"""本地文本diff路由"""
import base64
import os
import asyncio
from concurrent.futures import ProcessPoolExecutor
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, BackgroundTasks
from fastapi.encoders import jsonable_encoder
from sqlalchemy.orm import Session, joinedload
from models import LocalSession, LocalComment, LocalReply
from schemas import (
    LocalSessionCreate, LocalSessionOut,
    LocalCommentCreate, LocalCommentOut,
    LocalReplyCreate, LocalReplyOut
)
from dependencies import get_db, get_current_user, get_current_user_optional
from services import local_diff_service, docx_service

router = APIRouter(prefix="/local-diff", tags=["local-diff"])

# 创建进程池用于CPU密集型diff计算（最多2个进程，避免资源过度占用）
executor = ProcessPoolExecutor(max_workers=2)


def _room_id(session_id: int) -> str:
    """生成WebSocket房间ID"""
    raw = f"local|{session_id}"
    return base64.b64encode(raw.encode()).decode().replace("+", "").replace("/", "").replace("=", "")


async def _broadcast(room_id: str, message: dict):
    from websocket_manager import manager
    await manager.broadcast(room_id, message)


@router.post("/upload", response_model=dict)
async def upload_files(
    file_a: UploadFile = File(...),
    file_b: UploadFile = File(...),
    session_name: str = Form(None),
    full_context: bool = Form(True),  # 默认展开全文
    db: Session = Depends(get_db),
    user = Depends(get_current_user_optional)
):
    """
    上传两个文件进行对比
    file_a: 新版本文件
    file_b: 旧版本文件
    session_name: 自定义会话名称（可选，默认使用旧版本文件名）
    full_context: 是否显示全文
    """
    # 检查文件名是否相同
    if file_a.filename == file_b.filename:
        raise HTTPException(status_code=400, detail="不支持上传同名文件")

    # 检查文件类型
    allowed_text_extensions = {'.txt', '.md', '.py', '.js', '.java', '.cpp', '.c', '.h', '.css', '.html', '.xml', '.json', '.yaml', '.yml', '.sh', '.bat', '.sql', '.log', '.csv', '.ini', '.conf', '.cfg'}
    allowed_docx_extensions = {'.docx'}
    allowed_extensions = allowed_text_extensions | allowed_docx_extensions

    ext_a = os.path.splitext(file_a.filename)[1].lower()
    ext_b = os.path.splitext(file_b.filename)[1].lower()

    if ext_a not in allowed_extensions or ext_b not in allowed_extensions:
        raise HTTPException(
            status_code=400,
            detail=f"不支持的文件类型。支持文本文件和 .docx 文件"
        )

    # 读取文件内容
    file_a_bytes = await file_a.read()
    file_b_bytes = await file_b.read()

    # 根据文件类型提取文本
    try:
        if ext_a == '.docx':
            content_a = docx_service.extract_text_from_docx(file_a_bytes)
        else:
            content_a = file_a_bytes.decode('utf-8')

        if ext_b == '.docx':
            content_b = docx_service.extract_text_from_docx(file_b_bytes)
        else:
            content_b = file_b_bytes.decode('utf-8')
    except UnicodeDecodeError:
        raise HTTPException(status_code=400, detail="文本文件不是有效的UTF-8编码")
    except RuntimeError as e:
        raise HTTPException(status_code=400, detail=str(e))

    # 计算diff - 对于大文件使用进程池异步计算
    total_size = len(content_a) + len(content_b)
    if total_size > 100000:  # 超过10万字符使用进程池
        loop = asyncio.get_event_loop()
        lines, stats = await loop.run_in_executor(
            executor,
            local_diff_service.compute_local_diff,
            content_a, content_b, full_context
        )
    else:
        # 小文件直接计算
        lines, stats = local_diff_service.compute_local_diff(content_a, content_b, full_context=full_context)

    # 限制返回的行数，避免浏览器卡死
    max_lines = 50000
    if len(lines) > max_lines:
        raise HTTPException(
            status_code=400,
            detail=f"文件差异过大（{len(lines)} 行），超过最大限制 {max_lines} 行。请尝试对比较小的文件或文本片段。"
        )

    # 创建会话记录（存储文件内容以便其他用户加入）
    name = session_name or file_b.filename  # 默认使用旧版本文件名
    session = LocalSession(
        name=name,
        file_a_name=file_a.filename,
        file_b_name=file_b.filename,
        content_a=content_a,
        content_b=content_b,
        creator_id=user.id if user else None  # 未登录时显示为 None
    )
    db.add(session)
    db.commit()
    db.refresh(session)

    # 加载创建者信息
    session = db.query(LocalSession).options(joinedload(LocalSession.creator)).filter(LocalSession.id == session.id).first()

    return {
        "session": LocalSessionOut.model_validate(session),
        "lines": lines,
        "stats": stats,
        "content_a": content_a,
        "content_b": content_b
    }


@router.get("/sessions", response_model=list[LocalSessionOut])
def list_sessions(db: Session = Depends(get_db)):
    """获取所有会话列表"""
    sessions = (
        db.query(LocalSession)
        .options(joinedload(LocalSession.creator))
        .order_by(LocalSession.created_at.desc())
        .all()
    )
    return sessions


@router.get("/sessions/{session_id}", response_model=dict)
async def get_session(session_id: int, full_context: bool = False, db: Session = Depends(get_db)):
    """
    获取会话详情并重新计算diff（用于加入会话）
    session_id: 会话ID
    full_context: 是否显示全文
    """
    session = (
        db.query(LocalSession)
        .options(joinedload(LocalSession.creator))
        .filter(LocalSession.id == session_id)
        .first()
    )
    if not session:
        raise HTTPException(status_code=404, detail="会话不存在")

    # 重新计算diff - 对于大文件使用进程池
    total_size = len(session.content_a) + len(session.content_b)
    if total_size > 100000:
        loop = asyncio.get_event_loop()
        lines, stats = await loop.run_in_executor(
            executor,
            local_diff_service.compute_local_diff,
            session.content_a,
            session.content_b,
            full_context
        )
    else:
        lines, stats = local_diff_service.compute_local_diff(
            session.content_a,
            session.content_b,
            full_context=full_context
        )

    return {
        "session": LocalSessionOut.model_validate(session),
        "lines": lines,
        "stats": stats,
        "content_a": session.content_a,
        "content_b": session.content_b
    }


@router.post("/recompute")
async def recompute_diff(
    content_a: str = Form(...),
    content_b: str = Form(...),
    full_context: bool = Form(False)
):
    """
    重新计算diff（用于切换全文/仅变更模式）
    content_a: 新版本内容
    content_b: 旧版本内容
    full_context: 是否显示全文
    """
    # 对于大文件使用进程池
    total_size = len(content_a) + len(content_b)
    if total_size > 100000:
        loop = asyncio.get_event_loop()
        lines, stats = await loop.run_in_executor(
            executor,
            local_diff_service.compute_local_diff,
            content_a, content_b, full_context
        )
    else:
        lines, stats = local_diff_service.compute_local_diff(content_a, content_b, full_context=full_context)

    # 限制返回的行数
    max_lines = 50000
    if len(lines) > max_lines:
        raise HTTPException(
            status_code=400,
            detail=f"文件差异过大（{len(lines)} 行），超过最大限制 {max_lines} 行"
        )

    return {
        "lines": lines,
        "stats": stats
    }



@router.patch("/sessions/{session_id}/name")
def update_session_name(session_id: int, name: str = Form(...), db: Session = Depends(get_db)):
    """修改会话名称"""
    session = db.get(LocalSession, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="会话不存在")
    session.name = name
    db.commit()
    return {"name": name}


@router.delete("/sessions/{session_id}")
def delete_session(session_id: int, db: Session = Depends(get_db)):
    """删除会话及其所有评论"""
    session = db.get(LocalSession, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="会话不存在")
    db.delete(session)
    db.commit()
    return {"message": "删除成功"}


# ===== 评论相关 =====

@router.post("/comments", response_model=LocalCommentOut)
def create_comment(
    body: LocalCommentCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user=Depends(get_current_user)
):
    """创建评论"""
    session = db.get(LocalSession, body.session_id)
    if not session:
        raise HTTPException(status_code=404, detail="会话不存在")

    comment = LocalComment(
        session_id=body.session_id,
        line_start=body.line_start,
        line_end=body.line_end,
        selected_text=body.selected_text,
        content=body.content,
        author_id=user.id
    )
    db.add(comment)
    db.commit()
    db.refresh(comment)

    comment = db.query(LocalComment).options(
        joinedload(LocalComment.author),
        joinedload(LocalComment.replies).joinedload(LocalReply.author)
    ).filter(LocalComment.id == comment.id).first()

    room_id = _room_id(body.session_id)
    background_tasks.add_task(_broadcast, room_id, {
        "event": "new_comment",
        "data": jsonable_encoder(comment)
    })

    return comment


@router.get("/comments", response_model=list[LocalCommentOut])
def list_comments(session_id: int, db: Session = Depends(get_db)):
    """获取会话的所有评论"""
    return (
        db.query(LocalComment)
        .options(
            joinedload(LocalComment.author),
            joinedload(LocalComment.replies).joinedload(LocalReply.author)
        )
        .filter(LocalComment.session_id == session_id)
        .order_by(LocalComment.created_at)
        .all()
    )


@router.post("/comments/{comment_id}/replies", response_model=LocalReplyOut)
def create_reply(
    comment_id: int,
    body: LocalReplyCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user=Depends(get_current_user)
):
    """回复评论"""
    comment = db.get(LocalComment, comment_id)
    if not comment:
        raise HTTPException(status_code=404, detail="评论不存在")

    reply = LocalReply(
        comment_id=comment_id,
        content=body.content,
        author_id=user.id
    )
    db.add(reply)
    db.commit()
    db.refresh(reply)

    reply = db.query(LocalReply).options(
        joinedload(LocalReply.author)
    ).filter(LocalReply.id == reply.id).first()

    room_id = _room_id(comment.session_id)
    background_tasks.add_task(_broadcast, room_id, {
        "event": "new_reply",
        "data": {
            "comment_id": comment_id,
            "reply": jsonable_encoder(reply)
        }
    })

    return reply


@router.patch("/comments/{comment_id}/resolve")
def resolve_comment(
    comment_id: int,
    db: Session = Depends(get_db),
    user=Depends(get_current_user)
):
    """标记/取消标记评论为已解决（任何登录用户都可以操作）"""
    comment = db.get(LocalComment, comment_id)
    if not comment:
        raise HTTPException(status_code=404, detail="评论不存在")

    comment.is_resolved = not comment.is_resolved
    db.commit()
    return {"is_resolved": comment.is_resolved}


@router.delete("/comments/{comment_id}")
def delete_comment(
    comment_id: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user=Depends(get_current_user)
):
    """删除评论（仅评论作者可以删除）"""
    comment = db.get(LocalComment, comment_id)
    if not comment:
        raise HTTPException(status_code=404, detail="评论不存在")
    if comment.author_id != user.id:
        raise HTTPException(status_code=403, detail="只能删除自己的评论")

    session_id = comment.session_id
    db.delete(comment)
    db.commit()

    # 广播删除事件
    room_id = _room_id(session_id)
    background_tasks.add_task(_broadcast, room_id, {
        "event": "comment_deleted",
        "data": {"comment_id": comment_id}
    })

    return {"message": "删除成功"}
