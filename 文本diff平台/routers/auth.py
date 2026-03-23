from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from jose import jwt
from models import User
from schemas import UserLogin, Token
from dependencies import get_db
from config import JWT_SECRET, JWT_ALGORITHM, JWT_EXPIRE_MINUTES

router = APIRouter(prefix="/auth", tags=["auth"])

@router.post("/login", response_model=Token)
def login(body: UserLogin, db: Session = Depends(get_db)):
    """简化登录：只需用户名，自动创建用户"""
    username = body.username.strip()
    if not username:
        raise HTTPException(status_code=400, detail="请输入用户名")

    # 查找或创建用户
    user = db.query(User).filter(User.username == username).first()
    if not user:
        # 自动创建新用户
        user = User(username=username)
        db.add(user)
        db.commit()
        db.refresh(user)

    # 生成 token
    expire = datetime.now(timezone.utc) + timedelta(minutes=JWT_EXPIRE_MINUTES)
    token = jwt.encode({"sub": str(user.id), "exp": expire}, JWT_SECRET, algorithm=JWT_ALGORITHM)
    return {"access_token": token}

