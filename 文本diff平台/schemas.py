from datetime import datetime
from pydantic import BaseModel

# Auth
class UserLogin(BaseModel):
    username: str

class UserOut(BaseModel):
    id: int
    username: str
    created_at: datetime
    model_config = {"from_attributes": True}

class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"

# Comments
class CommentCreate(BaseModel):
    file_path: str
    r1: str
    r2: str
    line_start: int
    line_end: int
    selected_text: str
    content: str

class ReplyCreate(BaseModel):
    content: str

class ReplyOut(BaseModel):
    id: int
    comment_id: int
    content: str
    author: UserOut
    created_at: datetime
    model_config = {"from_attributes": True}

class CommentOut(BaseModel):
    id: int
    file_path: str
    revision_r1: str
    revision_r2: str
    line_start: int
    line_end: int
    selected_text: str
    content: str
    author: UserOut
    created_at: datetime
    is_resolved: bool
    replies: list[ReplyOut] = []
    model_config = {"from_attributes": True}


# Local Diff
class LocalSessionCreate(BaseModel):
    name: str
    file_a_name: str
    file_b_name: str


class LocalSessionOut(BaseModel):
    id: int
    name: str
    file_a_name: str
    file_b_name: str
    creator: UserOut | None
    created_at: datetime
    model_config = {"from_attributes": True}


class LocalCommentCreate(BaseModel):
    session_id: int
    line_start: int
    line_end: int
    selected_text: str
    content: str


class LocalReplyCreate(BaseModel):
    content: str


class LocalReplyOut(BaseModel):
    id: int
    comment_id: int
    content: str
    author: UserOut
    created_at: datetime
    model_config = {"from_attributes": True}


class LocalCommentOut(BaseModel):
    id: int
    session_id: int
    line_start: int
    line_end: int
    selected_text: str
    content: str
    author: UserOut
    created_at: datetime
    is_resolved: bool
    replies: list[LocalReplyOut] = []
    model_config = {"from_attributes": True}

