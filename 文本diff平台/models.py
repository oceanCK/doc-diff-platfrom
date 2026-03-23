from datetime import datetime, timezone
from sqlalchemy import Integer, String, Text, Boolean, DateTime, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship
from database import Base

class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    username: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=lambda: datetime.now(timezone.utc))

    comments: Mapped[list["Comment"]] = relationship(back_populates="author")
    replies: Mapped[list["Reply"]] = relationship(back_populates="author")

class Comment(Base):
    __tablename__ = "comments"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    file_path: Mapped[str] = mapped_column(Text, nullable=False)
    revision_r1: Mapped[str] = mapped_column(String(20), nullable=False)
    revision_r2: Mapped[str] = mapped_column(String(20), nullable=False)
    line_start: Mapped[int] = mapped_column(Integer, nullable=False)
    line_end: Mapped[int] = mapped_column(Integer, nullable=False)
    selected_text: Mapped[str] = mapped_column(Text, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    author_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=lambda: datetime.now(timezone.utc))
    is_resolved: Mapped[bool] = mapped_column(Boolean, default=False)

    author: Mapped["User"] = relationship(back_populates="comments")
    replies: Mapped[list["Reply"]] = relationship(back_populates="comment", cascade="all, delete-orphan")

class Reply(Base):
    __tablename__ = "replies"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    comment_id: Mapped[int] = mapped_column(Integer, ForeignKey("comments.id", ondelete="CASCADE"))
    content: Mapped[str] = mapped_column(Text, nullable=False)
    author_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=lambda: datetime.now(timezone.utc))

    comment: Mapped["Comment"] = relationship(back_populates="replies")
    author: Mapped["User"] = relationship(back_populates="replies")


class LocalSession(Base):
    """本地文本diff会话，记录上传的文件对及自定义命名"""
    __tablename__ = "local_sessions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)  # 自定义命名（默认旧版本文件名）
    file_a_name: Mapped[str] = mapped_column(String(200), nullable=False)  # 新版本文件名
    file_b_name: Mapped[str] = mapped_column(String(200), nullable=False)  # 旧版本文件名
    content_a: Mapped[str] = mapped_column(Text, nullable=False)  # 新版本内容
    content_b: Mapped[str] = mapped_column(Text, nullable=False)  # 旧版本内容
    creator_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id"), nullable=True)  # 创建者（可为空）
    created_at: Mapped[datetime] = mapped_column(DateTime, default=lambda: datetime.now(timezone.utc))

    creator: Mapped["User | None"] = relationship()
    local_comments: Mapped[list["LocalComment"]] = relationship(back_populates="session", cascade="all, delete-orphan")


class LocalComment(Base):
    """本地diff评论，关联到某个LocalSession"""
    __tablename__ = "local_comments"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    session_id: Mapped[int] = mapped_column(Integer, ForeignKey("local_sessions.id", ondelete="CASCADE"))
    line_start: Mapped[int] = mapped_column(Integer, nullable=False)
    line_end: Mapped[int] = mapped_column(Integer, nullable=False)
    selected_text: Mapped[str] = mapped_column(Text, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    author_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=lambda: datetime.now(timezone.utc))
    is_resolved: Mapped[bool] = mapped_column(Boolean, default=False)

    session: Mapped["LocalSession"] = relationship(back_populates="local_comments")
    author: Mapped["User"] = relationship()
    replies: Mapped[list["LocalReply"]] = relationship(back_populates="comment", cascade="all, delete-orphan")


class LocalReply(Base):
    __tablename__ = "local_replies"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    comment_id: Mapped[int] = mapped_column(Integer, ForeignKey("local_comments.id", ondelete="CASCADE"))
    content: Mapped[str] = mapped_column(Text, nullable=False)
    author_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=lambda: datetime.now(timezone.utc))

    comment: Mapped["LocalComment"] = relationship(back_populates="replies")
    author: Mapped["User"] = relationship()
