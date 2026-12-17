# Image Studio（生图工作台）

用户端 `/studio` 生图工作台的持久化任务队列、任务历史、图库与提示词模板库。

## 功能概览

- **持久化任务队列**：任务写入 PostgreSQL（`image_studio_jobs`），由进程内 Worker
  领取并执行；页面关闭或刷新后任务继续执行，重启后可恢复/清理过期任务。
- **任务历史**：分页查看任务参数、状态、错误/警告、耗时与结果图片，支持取消、
  复用参数、重试与删除。
- **图库**：集中展示已生成图片，支持搜索、按模型/方向筛选、分页、下载、复制
  图片/提示词、用作参考图、复用参数与删除。
- **图生图 / 参考图**：支持文生图与图生图，最多 4 张参考图（PNG/JPEG/WebP，单张
  20MB、总计 32MB），可从本地拖拽/粘贴/上传，或直接从图库选用。
- **多档清晰度模型**：基础模型 + 1K/2K/4K 清晰度档位；`gpt-image` 家族尺寸表
  与后端计费档一致（1:1 支持 1K/2K/4K，16:9 与 9:16 支持 2K/4K），`gpt-image-2.5+`
  额外提供 `xhigh`/`max` 质量档。
- **风格预设**：8 套内置风格词，可叠加自定义风格词；服务端拼接在提示词末尾后
  发送给网关。
- **本地放大**：可选 2K/4K 本地放大，服务端使用 CatmullRom 采样把上游输出放大到
  所选档位尺寸（不足时放缩，已满足时保留原图），输出 PNG。

## 执行架构

1. 用户在 `/studio` 选择自己的 API Key 提交任务，前端只调用用户登录态接口
   `POST /api/v1/image-studio/jobs`，不再直连网关。
2. 服务端校验 Key 归属、分组是否开启生图与参数后保存参考图，写入 `queued`
   任务并唤醒 Worker。
3. Worker 使用 `FOR UPDATE SKIP LOCKED` 领取任务，记录租约（默认 120 秒，定期续约），
   通过进程内 `http.Handler` 走真实网关路由调用 `/v1/images/generations` 或
   `/v1/images/edits`，沿用网关的鉴权、计费、限流、内容审核与故障切换。
4. 生成结果保存到本地存储目录（默认 `<data dir>/image-studio`），缩略信息写入
   `image_studio_assets`；任务标记 `succeeded`/`failed`/`canceled`。
5. 服务异常退出后，租约过期的 `running` 任务会被标记为 `failed`，不会自动重复
   提交上游请求（上游结果未知，请确认后重试）。

## 用户接口

所有接口位于 `/api/v1/image-studio`，使用 JWT 登录态鉴权，数据按用户隔离：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/jobs` | 创建任务（文生图/图生图），返回排队任务 |
| `GET` | `/jobs` | 任务历史分页（`page`、`page_size`、`status`、`q`） |
| `GET` | `/jobs/:id` | 任务详情（含结果资产，用于轮询） |
| `POST` | `/jobs/:id/cancel` | 取消排队/执行中的任务 |
| `DELETE` | `/jobs/:id` | 删除已终态任务及其图片 |
| `GET` | `/jobs/:id/inputs/:index` | 获取任务参考图（用于复用参数） |
| `GET` | `/assets` | 图库分页（`q`、`model`、`orientation`） |
| `GET` | `/assets/:id/file` | 图片文件（`?download=1` 返回附件头） |
| `DELETE` | `/assets/:id` | 删除单张图片 |
| `GET` | `/templates` | 提示词模板列表（`q`、`tag`、`sort`、`favorite`） |
| `POST` | `/templates` | 新建模板 |
| `PATCH` | `/templates/:id` | 更新模板（字段可选） |
| `DELETE` | `/templates/:id` | 删除模板 |
| `POST` | `/templates/:id/use` | 记录模板使用次数 |

## 配置

见 `deploy/config.example.yaml` 的 `image_studio` 段（均支持 `IMAGE_STUDIO_*`
环境变量覆盖）：

```yaml
image_studio:
  storage_dir: ""              # 默认 <data dir>/image-studio
  workers: 2                   # 0 表示不启动执行器
  max_queued_per_user: 10
  job_timeout_seconds: 1800
  lease_seconds: 120
  max_reference_images: 4
  max_reference_bytes: 20971520
  max_total_reference_bytes: 33554432
  max_asset_bytes: 67108864
```

## 数据库与存储

- 迁移文件：`backend/migrations/253_image_studio.sql`
  - `image_studio_jobs`：任务、参数 JSONB、输入文件元数据、队列租约
  - `image_studio_assets`：生成结果元数据（宽高、大小、是否本地放大等）
  - `image_studio_prompt_templates`：用户提示词模板
- 文件目录：
  - `assets/<job_id>/...`：生成图片
  - `inputs/<uuid>/...`：参考图（随任务删除清理）

## 测试

```bash
# 后端
cd backend
go test -tags=unit ./internal/service -run 'TestImageStudio|TestNormalizeImageStudio|TestBuildImageStudio|TestPrepareImageStudio|TestResizeImageStudio'
go test -tags=unit ./internal/repository -run 'TestImageStudioRepo'
go test -tags=unit ./internal/handler -run 'TestImageStudioHandler'

# 前端
cd frontend
node node_modules/vitest/vitest.mjs run src/utils/imageStudio src/components/imageStudio src/views/user/__tests__/ImageStudioView src/i18n/__tests__/localeKeyCompleteness.spec.ts
```
