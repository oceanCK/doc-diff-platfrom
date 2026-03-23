# 文本 Diff 平台

一个支持本地文件和 SVN 文件对比的 Web 平台，支持多人协作和实时评论。

## 功能特性

### 本地文本 Diff（默认）
- 📂 支持文本文件和 .docx 文档对比
- 🔍 Word 删除线识别和显示
- 📊 分屏对比显示（左绿右红）
- 📈 统计信息（相同、新增、删除、修改行数）
- 🔎 筛选功能（仅看删减/新增/全部）
- 📖 展开全文显示所有上下文
- 💬 评论系统（文本选中添加评论、回复、标记解决）
- 👥 多人协作（实时在线用户、评论同步）
- 📝 会话管理（自定义命名、重命名、删除、历史记录）

### SVN 文本 Diff
- 🔗 SVN 仓库文件对比
- 📜 提交历史查看
- 💬 评论系统
- 📊 Excel 文件对比支持

## 快速开始

### 1. 安装依赖

```bash
pip install -r requirements.txt
```

### 2. 启动服务

```bash
python run.py
```

服务将在 `http://localhost:8001` 启动

### 3. 其他命令

```bash
# 停止服务
python run.py stop

# 查看状态
python run.py status
```

## 使用说明

### 本地文件对比（默认首页）

1. 访问 `http://localhost:8001`（直接显示本地文件对比界面）
2. 上传新版本文件（左侧）和旧版本文件（右侧）
3. 点击"开始对比"查看差异
4. 选中文本可添加评论（需登录）

### SVN 文件对比

1. 访问 `http://localhost:8001/svn`
2. 搜索或浏览仓库文件
3. 选择文件查看 diff

### 多人协作

1. 用户A创建对比会话
2. 用户B在历史会话列表中点击"加入协作"
3. 所有用户可以：
   - 查看相同的 diff 结果
   - 添加评论和回复
   - 看到实时在线用户

### 最佳实践

- **多人协作时**：建议所有用户使用"仅看变更"模式
- **查看上下文**：临时切换到"展开全文"，看完后切回来
- **添加评论**：在"仅看变更"模式下添加评论，定位更准确

## 技术栈

- **后端**: FastAPI + SQLAlchemy + SQLite
- **前端**: 原生 JavaScript + WebSocket
- **文件处理**: python-docx (Word 文档)、openpyxl (Excel)
- **版本控制**: SVN 命令行工具

## 项目结构

```
├── main.py                 # FastAPI 应用入口
├── run.py                  # 服务启动脚本（统一入口）
├── config.py               # 配置文件
├── database.py             # 数据库配置
├── models.py               # 数据模型
├── schemas.py              # Pydantic 模型
├── dependencies.py         # 依赖注入
├── websocket_manager.py    # WebSocket 管理
├── routers/                # API 路由
│   ├── auth.py            # 认证路由
│   ├── files.py           # SVN 文件路由
│   ├── comments.py        # SVN 评论路由
│   └── local_diff.py      # 本地 diff 路由
├── services/               # 业务逻辑
│   ├── diff_parser.py     # Diff 解析
│   ├── svn_service.py     # SVN 服务
│   ├── local_diff_service.py  # 本地 diff 服务
│   ├── docx_service.py    # Word 文档处理
│   └── xlsx_service.py    # Excel 处理
├── templates/              # HTML 模板
│   ├── index.html         # 首页
│   ├── login.html         # 登录页
│   ├── diff.html          # SVN diff 页面
│   └── local_diff.html    # 本地 diff 页面
└── static/                 # 静态资源
    ├── css/
    ├── js/
    └── ...
```

## 配置说明

编辑 `config.py` 修改配置：

```python
# 数据库
DATABASE_URL = "sqlite:///./diff_platform.db"

# JWT 密钥
JWT_SECRET = "your-secret-key"

# SVN 仓库路径（如果使用 SVN 功能）
SVN_REPO_PATH = "/path/to/svn/repo"
```

## 性能优化

- ✅ Diff 结果缓存（切换模式时无需重新计算）
- ✅ 防抖保护（避免重复点击）
- ✅ 渲染限制（最大 10,000 行）
- ✅ 数组拼接优化（提升渲染性能）

## 许可证

MIT License
