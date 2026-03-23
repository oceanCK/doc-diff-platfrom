"""本地文件diff服务"""
import difflib
from typing import Tuple


def compute_local_diff(content_a: str, content_b: str, full_context: bool = False) -> Tuple[list[dict], dict]:
    """
    计算两个文本内容的diff
    content_a: 新版本内容
    content_b: 旧版本内容
    full_context: 是否显示全文（包含所有上下文）
    返回: (lines, stats)
    """
    lines_a = content_a.splitlines(keepends=False)
    lines_b = content_b.splitlines(keepends=False)

    # 使用difflib生成unified diff
    if full_context:
        # 全文模式：设置超大的上下文行数
        diff = difflib.unified_diff(
            lines_b, lines_a,
            fromfile='旧版本', tofile='新版本',
            lineterm='',
            n=999999  # 显示所有上下文
        )
    else:
        # 默认模式：只显示变更附近的上下文
        diff = difflib.unified_diff(
            lines_b, lines_a,
            fromfile='旧版本', tofile='新版本',
            lineterm='',
            n=3  # 默认显示3行上下文
        )

    # 解析diff为行级结构
    lines = []
    old_no = 0
    new_no = 0
    idx = 0

    # 统计信息
    stats = {
        'same': 0,      # 相同行数
        'added': 0,     # 新增行数
        'deleted': 0,   # 删除行数
        'modified': 0   # 修改行数（删除+新增配对）
    }

    for raw_line in diff:
        # 跳过文件头
        if raw_line.startswith('---') or raw_line.startswith('+++'):
            continue

        # hunk头 @@ -a,b +c,d @@
        if raw_line.startswith('@@'):
            import re
            match = re.match(r'^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@', raw_line)
            if match:
                old_no = int(match.group(1))
                new_no = int(match.group(2))
                lines.append({
                    "index": idx,
                    "old_no": None,
                    "new_no": None,
                    "type": "hunk",
                    "content": raw_line
                })
                idx += 1
            continue

        if raw_line.startswith('+'):
            lines.append({
                "index": idx,
                "old_no": None,
                "new_no": new_no,
                "type": "add",
                "content": raw_line[1:]
            })
            new_no += 1
            stats['added'] += 1
        elif raw_line.startswith('-'):
            lines.append({
                "index": idx,
                "old_no": old_no,
                "new_no": None,
                "type": "del",
                "content": raw_line[1:]
            })
            old_no += 1
            stats['deleted'] += 1
        else:
            # 上下文行
            content = raw_line[1:] if raw_line.startswith(' ') else raw_line
            lines.append({
                "index": idx,
                "old_no": old_no,
                "new_no": new_no,
                "type": "ctx",
                "content": content
            })
            old_no += 1
            new_no += 1
            stats['same'] += 1

        idx += 1

    # 计算修改行数（简单估算：取删除和新增的较小值）
    stats['modified'] = min(stats['deleted'], stats['added'])

    return lines, stats
