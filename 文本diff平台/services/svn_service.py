import subprocess
import os
from config import SVN_REPO_PATH

def _decode(data: bytes) -> str:
    if not data:
        return ""
    # SVN 在中文 Windows 上输出混合编码：
    # 头部/路径等是 GBK，而文件内容可能是 UTF-8
    # 按行分别尝试解码，每行独立选择编码
    lines = []
    for raw_line in data.split(b"\n"):
        raw_line = raw_line.rstrip(b"\r")
        try:
            lines.append(raw_line.decode("utf-8"))
        except UnicodeDecodeError:
            lines.append(raw_line.decode("gbk", errors="replace"))
    return "\n".join(lines)

def _safe_path(path: str) -> str:
    """校验路径，防止路径遍历攻击"""
    full = os.path.normpath(os.path.join(SVN_REPO_PATH, path))
    if not os.path.abspath(full).startswith(os.path.abspath(SVN_REPO_PATH)):
        raise RuntimeError("非法路径")
    return full

def _run(cmd: list[str]) -> str:
    result = subprocess.run(cmd, capture_output=True)
    if result.returncode != 0:
        err = _decode(result.stderr).strip()
        raise RuntimeError(err or "SVN 命令执行失败")
    return _decode(result.stdout)

def search_files(keyword: str) -> list[dict]:
    """在 SVN 工作副本目录下递归搜索文件名包含 keyword 的文件"""
    matches = []
    for root, dirs, files in os.walk(SVN_REPO_PATH):
        # 跳过 .svn 目录
        dirs[:] = [d for d in dirs if d != ".svn"]
        for f in files:
            if keyword.lower() in f.lower():
                full = os.path.join(root, f)
                rel = os.path.relpath(full, SVN_REPO_PATH).replace("\\", "/")
                matches.append({"name": f, "path": rel})
    return matches[:50]  # 最多返回50条

def list_dir(rel_path: str = "") -> list[dict]:
    """列出指定相对路径下的文件和文件夹"""
    target = _safe_path(rel_path)
    if not os.path.isdir(target):
        raise RuntimeError("路径不存在")
    items = []
    for name in sorted(os.listdir(target)):
        if name == ".svn":
            continue
        full = os.path.join(target, name)
        rel = os.path.relpath(full, SVN_REPO_PATH).replace("\\", "/")
        is_dir = os.path.isdir(full)
        items.append({"name": name, "path": rel, "is_dir": is_dir})
    return items

def get_log(path: str) -> list[dict]:
    """获取文件的 SVN 提交历史"""
    full_path = _safe_path(path)
    output = _run(["svn", "log", "--limit", "30", full_path])
    entries = []
    blocks = output.strip().split("-" * 72)
    for block in blocks:
        block = block.strip()
        if not block:
            continue
        lines = block.splitlines()
        if not lines:
            continue
        header = lines[0]
        parts = [p.strip() for p in header.split("|")]
        if len(parts) < 4:
            continue
        message = "\n".join(lines[2:]).strip() if len(lines) > 2 else ""
        entries.append({
            "revision": parts[0].lstrip("r"),
            "author": parts[1],
            "date": parts[2],
            "message": message,
        })
    return entries

def get_diff(path: str, r1: str, r2: str, full_context: bool = False) -> str:
    """获取两个版本之间的 unified diff 文本"""
    full_path = _safe_path(path)
    cmd = ["svn", "diff", "-r", f"{r1}:{r2}"]
    if full_context:
        cmd += ["-x", "-U99999"]
    cmd.append(full_path)
    return _run(cmd)

def get_file_content(path: str, rev: str) -> str:
    """获取指定版本的文件内容"""
    full_path = _safe_path(path)
    return _run(["svn", "cat", "-r", rev, full_path])

def get_file_content_bytes(path: str, rev: str) -> bytes:
    """获取指定版本的文件原始二进制内容（用于 xlsx 等二进制文件）"""
    full_path = _safe_path(path)
    result = subprocess.run(["svn", "cat", "-r", rev, full_path], capture_output=True)
    if result.returncode != 0:
        err = _decode(result.stderr).strip()
        raise RuntimeError(err or "SVN 命令执行失败")
    return result.stdout
