import re

def parse_diff(unified_diff: str) -> list[dict]:
    """
    将 unified diff 文本解析为行级结构列表。
    返回: [{index, old_no, new_no, type: 'add'|'del'|'ctx'|'hunk', content}]
    """
    lines = []
    old_no = 0
    new_no = 0
    idx = 0

    for raw_line in unified_diff.splitlines():
        # 跳过 diff 头部信息行
        if raw_line.startswith("Index:") or raw_line.startswith("===") or \
           raw_line.startswith("---") or raw_line.startswith("+++"):
            continue

        # 跳过 SVN/Git 的 No newline at end of file 标记
        if raw_line.startswith("\\ "):
            continue

        # hunk 头 @@ -a,b +c,d @@
        hunk_match = re.match(r"^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@", raw_line)
        if hunk_match:
            old_no = int(hunk_match.group(1))
            new_no = int(hunk_match.group(2))
            lines.append({"index": idx, "old_no": None, "new_no": None,
                          "type": "hunk", "content": raw_line})
            idx += 1
            continue

        if raw_line.startswith("+"):
            lines.append({"index": idx, "old_no": None, "new_no": new_no,
                          "type": "add", "content": raw_line[1:]})
            new_no += 1
        elif raw_line.startswith("-"):
            lines.append({"index": idx, "old_no": old_no, "new_no": None,
                          "type": "del", "content": raw_line[1:]})
            old_no += 1
        else:
            # 上下文行（空格开头）
            content = raw_line[1:] if raw_line.startswith(" ") else raw_line
            lines.append({"index": idx, "old_no": old_no, "new_no": new_no,
                          "type": "ctx", "content": content})
            old_no += 1
            new_no += 1
        idx += 1

    return lines
