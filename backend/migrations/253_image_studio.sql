-- 生图工作台二期：持久化任务队列、任务历史、图库资产与提示词模板库。
-- 仅新增表与索引，不改动已有表结构；重复执行安全。

CREATE TABLE IF NOT EXISTS image_studio_jobs (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL,
    api_key_id BIGINT NOT NULL,
    api_key_name VARCHAR(128) NOT NULL DEFAULT '',
    status VARCHAR(16) NOT NULL DEFAULT 'queued',
    mode VARCHAR(16) NOT NULL DEFAULT 'generate',
    model VARCHAR(128) NOT NULL,
    prompt TEXT NOT NULL,
    params JSONB NOT NULL DEFAULT '{}'::jsonb,
    input_files JSONB NOT NULL DEFAULT '[]'::jsonb,
    client_ip VARCHAR(64) NOT NULL DEFAULT '',
    error_message TEXT NOT NULL DEFAULT '',
    warning TEXT NOT NULL DEFAULT '',
    duration_ms BIGINT NOT NULL DEFAULT 0,
    queue_owner VARCHAR(64) NOT NULL DEFAULT '',
    queue_lease_until BIGINT NOT NULL DEFAULT 0,
    attempts INT NOT NULL DEFAULT 0,
    started_at TIMESTAMPTZ NULL,
    finished_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_image_studio_jobs_user_created
    ON image_studio_jobs (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_image_studio_jobs_status_id
    ON image_studio_jobs (status, id);
CREATE INDEX IF NOT EXISTS idx_image_studio_jobs_status_lease
    ON image_studio_jobs (status, queue_lease_until);

CREATE TABLE IF NOT EXISTS image_studio_assets (
    id BIGSERIAL PRIMARY KEY,
    job_id BIGINT NOT NULL REFERENCES image_studio_jobs(id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL,
    asset_index INT NOT NULL DEFAULT 0,
    file_name VARCHAR(512) NOT NULL,
    mime_type VARCHAR(64) NOT NULL DEFAULT 'image/png',
    width INT NOT NULL DEFAULT 0,
    height INT NOT NULL DEFAULT 0,
    bytes BIGINT NOT NULL DEFAULT 0,
    requested_size VARCHAR(32) NOT NULL DEFAULT '',
    actual_size VARCHAR(32) NOT NULL DEFAULT '',
    model VARCHAR(128) NOT NULL DEFAULT '',
    quality VARCHAR(32) NOT NULL DEFAULT '',
    output_format VARCHAR(16) NOT NULL DEFAULT '',
    revised_prompt TEXT NOT NULL DEFAULT '',
    upscaled BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_image_studio_assets_user_created
    ON image_studio_assets (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_image_studio_assets_job
    ON image_studio_assets (job_id, asset_index);

CREATE TABLE IF NOT EXISTS image_studio_prompt_templates (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL,
    name VARCHAR(200) NOT NULL,
    prompt TEXT NOT NULL,
    tags JSONB NOT NULL DEFAULT '[]'::jsonb,
    params JSONB NOT NULL DEFAULT '{}'::jsonb,
    favorite BOOLEAN NOT NULL DEFAULT FALSE,
    use_count INT NOT NULL DEFAULT 0,
    last_used_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_image_studio_templates_user_updated
    ON image_studio_prompt_templates (user_id, updated_at DESC, id DESC);
