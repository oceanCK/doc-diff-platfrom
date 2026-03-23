"""Word文档(.docx)文本提取服务"""
from io import BytesIO
from docx import Document


def extract_text_from_docx(file_bytes: bytes) -> str:
    """
    从 .docx 文件中提取纯文本内容
    保留段落结构，每个段落一行
    保留删除线格式：用 [删除线:文本] 标记
    """
    try:
        doc = Document(BytesIO(file_bytes))
        paragraphs = []

        for para in doc.paragraphs:
            # 处理段落中的每个 run（文本片段）
            para_text = []
            for run in para.runs:
                text = run.text
                if not text:
                    continue

                # 检查是否有删除线格式
                if run.font.strike:
                    # 用特殊标记包裹删除线文本
                    para_text.append(f"[删除线:{text}]")
                else:
                    para_text.append(text)

            # 合并段落文本
            full_text = ''.join(para_text).strip()
            paragraphs.append(full_text)

        return '\n'.join(paragraphs)
    except Exception as e:
        raise RuntimeError(f"无法解析 .docx 文件: {str(e)}")

