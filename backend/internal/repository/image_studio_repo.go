package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/Wei-Shaw/sub2api/internal/service"
	"github.com/lib/pq"
)

type imageStudioSQLExecutor interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

type imageStudioRepository struct {
	db  *sql.DB
	sql imageStudioSQLExecutor
}

func NewImageStudioRepository(db *sql.DB) service.ImageStudioRepository {
	return &imageStudioRepository{db: db, sql: db}
}

func newImageStudioRepositoryWithSQL(db *sql.DB, exec imageStudioSQLExecutor) *imageStudioRepository {
	return &imageStudioRepository{db: db, sql: exec}
}

const imageStudioJobColumns = `id, user_id, api_key_id, api_key_name, status, mode, model, prompt, params, input_files,
	client_ip, error_message, warning, duration_ms, queue_owner, queue_lease_until, attempts,
	started_at, finished_at, created_at, updated_at`

type imageStudioJobScanner interface {
	Scan(dest ...any) error
}

func scanImageStudioJobRow(scanner imageStudioJobScanner) (*service.ImageStudioJob, error) {
	var (
		job       service.ImageStudioJob
		paramsRaw []byte
		inputsRaw []byte
		startedAt sql.NullTime
		finished  sql.NullTime
	)
	err := scanner.Scan(
		&job.ID, &job.UserID, &job.APIKeyID, &job.APIKeyName, &job.Status, &job.Mode, &job.Model, &job.Prompt,
		&paramsRaw, &inputsRaw, &job.ClientIP, &job.ErrorMessage, &job.Warning, &job.DurationMS,
		&job.QueueOwner, &job.QueueLeaseTill, &job.Attempts, &startedAt, &finished, &job.CreatedAt, &job.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	if len(paramsRaw) > 0 {
		_ = json.Unmarshal(paramsRaw, &job.Params)
	}
	if len(inputsRaw) > 0 {
		_ = json.Unmarshal(inputsRaw, &job.InputFiles)
	}
	if startedAt.Valid {
		value := startedAt.Time
		job.StartedAt = &value
	}
	if finished.Valid {
		value := finished.Time
		job.FinishedAt = &value
	}
	job.Assets = []service.ImageStudioAsset{}
	return &job, nil
}

func marshalImageStudioParams(params service.ImageStudioJobParams) string {
	data, err := json.Marshal(params)
	if err != nil {
		return "{}"
	}
	return string(data)
}

func marshalImageStudioInputs(inputs []service.ImageStudioInputFile) string {
	if inputs == nil {
		inputs = []service.ImageStudioInputFile{}
	}
	data, err := json.Marshal(inputs)
	if err != nil {
		return "[]"
	}
	return string(data)
}

func (r *imageStudioRepository) CreateJob(ctx context.Context, job *service.ImageStudioJob) (*service.ImageStudioJob, error) {
	if job == nil {
		return nil, errors.New("nil image studio job")
	}
	if job.Status == "" {
		job.Status = service.ImageStudioStatusQueued
	}
	if job.Mode == "" {
		job.Mode = service.ImageStudioModeGenerate
	}
	row := r.sql.QueryRowContext(ctx, `
		INSERT INTO image_studio_jobs
			(user_id, api_key_id, api_key_name, status, mode, model, prompt, params, input_files, client_ip)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10)
		RETURNING `+imageStudioJobColumns,
		job.UserID, job.APIKeyID, job.APIKeyName, job.Status, job.Mode, job.Model, job.Prompt,
		marshalImageStudioParams(job.Params), marshalImageStudioInputs(job.InputFiles), job.ClientIP,
	)
	created, err := scanImageStudioJobRow(row)
	if err != nil {
		return nil, err
	}
	return created, nil
}

func (r *imageStudioRepository) GetJob(ctx context.Context, userID, id int64) (*service.ImageStudioJob, error) {
	row := r.sql.QueryRowContext(ctx,
		`SELECT `+imageStudioJobColumns+` FROM image_studio_jobs WHERE id = $1 AND user_id = $2`, id, userID)
	job, err := scanImageStudioJobRow(row)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, service.ErrImageStudioJobNotFound
		}
		return nil, err
	}
	assets, err := r.listJobAssets(ctx, job.ID)
	if err != nil {
		return nil, err
	}
	job.Assets = assets
	return job, nil
}

func (r *imageStudioRepository) ListJobs(ctx context.Context, userID int64, filter service.ImageStudioJobFilter) ([]*service.ImageStudioJob, int64, error) {
	where := []string{"user_id = $1"}
	args := []any{userID}
	if filter.Status != "" {
		args = append(args, filter.Status)
		where = append(where, fmt.Sprintf("status = $%d", len(args)))
	}
	if strings.TrimSpace(filter.Keyword) != "" {
		args = append(args, "%"+strings.TrimSpace(filter.Keyword)+"%")
		placeholder := fmt.Sprintf("$%d", len(args))
		where = append(where, fmt.Sprintf("(prompt ILIKE %s OR model ILIKE %s OR COALESCE(error_message, '') ILIKE %s)", placeholder, placeholder, placeholder))
	}
	whereSQL := strings.Join(where, " AND ")

	var total int64
	if err := r.sql.QueryRowContext(ctx, `SELECT COUNT(*) FROM image_studio_jobs WHERE `+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	if total == 0 {
		return []*service.ImageStudioJob{}, 0, nil
	}
	offset := (filter.Page - 1) * filter.PageSize
	if offset < 0 {
		offset = 0
	}
	queryArgs := append(append([]any{}, args...), filter.PageSize, offset)
	query := fmt.Sprintf(`SELECT %s FROM image_studio_jobs WHERE %s ORDER BY created_at DESC, id DESC LIMIT $%d OFFSET $%d`,
		imageStudioJobColumns, whereSQL, len(args)+1, len(args)+2)
	rows, err := r.sql.QueryContext(ctx, query, queryArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	jobs := make([]*service.ImageStudioJob, 0, filter.PageSize)
	ids := make([]int64, 0, filter.PageSize)
	for rows.Next() {
		job, scanErr := scanImageStudioJobRow(rows)
		if scanErr != nil {
			return nil, 0, scanErr
		}
		jobs = append(jobs, job)
		ids = append(ids, job.ID)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	if len(ids) == 0 {
		return jobs, total, nil
	}
	assetRows, err := r.sql.QueryContext(ctx,
		`SELECT `+imageStudioAssetColumns+` FROM image_studio_assets a WHERE a.job_id = ANY($1) ORDER BY a.job_id ASC, a.asset_index ASC, a.id ASC`,
		pq.Array(ids))
	if err != nil {
		return nil, 0, err
	}
	defer assetRows.Close()
	byJob := make(map[int64][]service.ImageStudioAsset, len(ids))
	for assetRows.Next() {
		asset, scanErr := scanImageStudioAssetRow(assetRows)
		if scanErr != nil {
			return nil, 0, scanErr
		}
		byJob[asset.JobID] = append(byJob[asset.JobID], *asset)
	}
	if err := assetRows.Err(); err != nil {
		return nil, 0, err
	}
	for _, job := range jobs {
		if assets, ok := byJob[job.ID]; ok {
			job.Assets = assets
		}
	}
	return jobs, total, nil
}

func (r *imageStudioRepository) CountActiveJobs(ctx context.Context, userID int64) (int64, error) {
	var count int64
	err := r.sql.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM image_studio_jobs WHERE user_id = $1 AND status IN ('queued', 'running')`, userID).Scan(&count)
	return count, err
}

func (r *imageStudioRepository) ClaimNextQueuedJob(ctx context.Context, owner string, leaseUntil time.Time) (*service.ImageStudioJob, error) {
	row := r.sql.QueryRowContext(ctx, `
		UPDATE image_studio_jobs
		SET status = 'running', queue_owner = $1, queue_lease_until = $2, attempts = attempts + 1,
			started_at = COALESCE(started_at, NOW()), updated_at = NOW()
		WHERE id = (
			SELECT id FROM image_studio_jobs
			WHERE status = 'queued'
			ORDER BY id ASC
			FOR UPDATE SKIP LOCKED
			LIMIT 1
		)
		RETURNING `+imageStudioJobColumns,
		owner, leaseUntil.Unix(),
	)
	job, err := scanImageStudioJobRow(row)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	return job, nil
}

func (r *imageStudioRepository) RenewJobLease(ctx context.Context, jobID int64, owner string, leaseUntil time.Time) (bool, error) {
	result, err := r.sql.ExecContext(ctx, `
		UPDATE image_studio_jobs
		SET queue_lease_until = $3, updated_at = NOW()
		WHERE id = $1 AND queue_owner = $2 AND status = 'running'`,
		jobID, owner, leaseUntil.Unix())
	if err != nil {
		return false, err
	}
	affected, err := result.RowsAffected()
	if err != nil {
		return false, err
	}
	return affected > 0, nil
}

func (r *imageStudioRepository) CompleteJob(ctx context.Context, jobID int64, owner string, completion service.ImageStudioJobCompletion) (bool, error) {
	result, err := r.sql.ExecContext(ctx, `
		UPDATE image_studio_jobs
		SET status = $3, error_message = $4, warning = $5, duration_ms = $6,
			finished_at = NOW(), updated_at = NOW(), queue_owner = '', queue_lease_until = 0
		WHERE id = $1 AND status = 'running' AND queue_owner = $2`,
		jobID, owner, completion.Status, completion.ErrorMessage, completion.Warning, completion.DurationMS)
	if err != nil {
		return false, err
	}
	affected, err := result.RowsAffected()
	if err != nil {
		return false, err
	}
	return affected > 0, nil
}

func (r *imageStudioRepository) MarkStaleRunningFailed(ctx context.Context, now time.Time, message string) (int64, error) {
	result, err := r.sql.ExecContext(ctx, `
		UPDATE image_studio_jobs
		SET status = 'failed', error_message = $2, finished_at = NOW(), updated_at = NOW(),
			queue_owner = '', queue_lease_until = 0
		WHERE status = 'running' AND queue_lease_until > 0 AND queue_lease_until < $1`,
		now.Unix(), message)
	if err != nil {
		return 0, err
	}
	return result.RowsAffected()
}

func (r *imageStudioRepository) CancelJob(ctx context.Context, userID, id int64) (*service.ImageStudioJob, bool, error) {
	row := r.sql.QueryRowContext(ctx, `
		UPDATE image_studio_jobs
		SET status = 'canceled', finished_at = NOW(), updated_at = NOW(), queue_owner = '', queue_lease_until = 0
		WHERE user_id = $1 AND id = $2 AND status IN ('queued', 'running')
		RETURNING `+imageStudioJobColumns, userID, id)
	job, err := scanImageStudioJobRow(row)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, false, nil
		}
		return nil, false, err
	}
	assets, err := r.listJobAssets(ctx, job.ID)
	if err != nil {
		return nil, false, err
	}
	job.Assets = assets
	return job, true, nil
}

func (r *imageStudioRepository) DeleteJob(ctx context.Context, userID, id int64) (bool, error) {
	result, err := r.sql.ExecContext(ctx,
		`DELETE FROM image_studio_jobs WHERE user_id = $1 AND id = $2 AND status NOT IN ('queued', 'running')`, userID, id)
	if err != nil {
		return false, err
	}
	affected, err := result.RowsAffected()
	if err != nil {
		return false, err
	}
	return affected > 0, nil
}

const imageStudioAssetColumns = `a.id, a.job_id, a.user_id, a.asset_index, a.file_name, a.mime_type, a.width, a.height,
	a.bytes, a.requested_size, a.actual_size, a.model, a.quality, a.output_format, a.revised_prompt, a.upscaled, a.created_at`

func scanImageStudioAssetRow(scanner imageStudioJobScanner) (*service.ImageStudioAsset, error) {
	var asset service.ImageStudioAsset
	err := scanner.Scan(
		&asset.ID, &asset.JobID, &asset.UserID, &asset.Index, &asset.FileName, &asset.MimeType,
		&asset.Width, &asset.Height, &asset.Bytes, &asset.RequestedSize, &asset.ActualSize,
		&asset.Model, &asset.Quality, &asset.OutputFormat, &asset.RevisedPrompt, &asset.Upscaled, &asset.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	return &asset, nil
}

func scanImageStudioAssetListRow(scanner imageStudioJobScanner) (*service.ImageStudioAsset, error) {
	var (
		asset     service.ImageStudioAsset
		jobPrompt string
		jobModel  string
		paramsRaw []byte
		jobMode   string
		jobStatus string
	)
	err := scanner.Scan(
		&asset.ID, &asset.JobID, &asset.UserID, &asset.Index, &asset.FileName, &asset.MimeType,
		&asset.Width, &asset.Height, &asset.Bytes, &asset.RequestedSize, &asset.ActualSize,
		&asset.Model, &asset.Quality, &asset.OutputFormat, &asset.RevisedPrompt, &asset.Upscaled, &asset.CreatedAt,
		&jobPrompt, &jobModel, &paramsRaw, &jobMode, &jobStatus,
	)
	if err != nil {
		return nil, err
	}
	asset.JobPrompt = jobPrompt
	asset.JobModel = jobModel
	asset.JobMode = jobMode
	asset.JobStatus = jobStatus
	if len(paramsRaw) > 0 {
		var params service.ImageStudioJobParams
		if json.Unmarshal(paramsRaw, &params) == nil {
			asset.JobParams = &params
		}
	}
	return &asset, nil
}

func (r *imageStudioRepository) InsertAssets(ctx context.Context, jobID, userID int64, assets []service.ImageStudioAsset) ([]service.ImageStudioAsset, error) {
	if len(assets) == 0 {
		return []service.ImageStudioAsset{}, nil
	}
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()
	out := make([]service.ImageStudioAsset, 0, len(assets))
	for index := range assets {
		asset := assets[index]
		asset.JobID = jobID
		asset.UserID = userID
		if asset.CreatedAt.IsZero() {
			asset.CreatedAt = time.Now().UTC()
		}
		err := tx.QueryRowContext(ctx, `
			INSERT INTO image_studio_assets
				(job_id, user_id, asset_index, file_name, mime_type, width, height, bytes,
				 requested_size, actual_size, model, quality, output_format, revised_prompt, upscaled, created_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
			RETURNING id`,
			jobID, userID, asset.Index, asset.FileName, asset.MimeType, asset.Width, asset.Height, asset.Bytes,
			asset.RequestedSize, asset.ActualSize, asset.Model, asset.Quality, asset.OutputFormat,
			asset.RevisedPrompt, asset.Upscaled, asset.CreatedAt,
		).Scan(&asset.ID)
		if err != nil {
			return nil, err
		}
		out = append(out, asset)
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *imageStudioRepository) GetAsset(ctx context.Context, userID, id int64) (*service.ImageStudioAsset, error) {
	row := r.sql.QueryRowContext(ctx,
		`SELECT `+imageStudioAssetColumns+` FROM image_studio_assets a WHERE a.id = $1 AND a.user_id = $2`, id, userID)
	asset, err := scanImageStudioAssetRow(row)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, service.ErrImageStudioAssetNotFound
		}
		return nil, err
	}
	return asset, nil
}

func (r *imageStudioRepository) ListAssets(ctx context.Context, userID int64, filter service.ImageStudioAssetFilter) ([]*service.ImageStudioAsset, int64, error) {
	where := []string{"a.user_id = $1", "j.status = 'succeeded'"}
	args := []any{userID}
	if strings.TrimSpace(filter.Keyword) != "" {
		args = append(args, "%"+strings.TrimSpace(filter.Keyword)+"%")
		placeholder := fmt.Sprintf("$%d", len(args))
		where = append(where, fmt.Sprintf("(j.prompt ILIKE %s OR j.model ILIKE %s OR COALESCE(a.model, '') ILIKE %s OR COALESCE(a.revised_prompt, '') ILIKE %s)",
			placeholder, placeholder, placeholder, placeholder))
	}
	if strings.TrimSpace(filter.Model) != "" {
		args = append(args, strings.TrimSpace(filter.Model))
		where = append(where, fmt.Sprintf("COALESCE(NULLIF(a.model, ''), j.model) = $%d", len(args)))
	}
	switch filter.Orientation {
	case "landscape":
		where = append(where, "a.width > a.height")
	case "portrait":
		where = append(where, "a.width < a.height")
	case "square":
		where = append(where, "a.width > 0 AND a.width = a.height")
	}
	whereSQL := strings.Join(where, " AND ")
	var total int64
	if err := r.sql.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM image_studio_assets a JOIN image_studio_jobs j ON j.id = a.job_id WHERE `+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	if total == 0 {
		return []*service.ImageStudioAsset{}, 0, nil
	}
	offset := (filter.Page - 1) * filter.PageSize
	if offset < 0 {
		offset = 0
	}
	queryArgs := append(append([]any{}, args...), filter.PageSize, offset)
	query := fmt.Sprintf(`
		SELECT %s, j.prompt, j.model, j.params, j.mode, j.status
		FROM image_studio_assets a
		JOIN image_studio_jobs j ON j.id = a.job_id
		WHERE %s
		ORDER BY a.created_at DESC, a.id DESC
		LIMIT $%d OFFSET $%d`,
		imageStudioAssetColumns, whereSQL, len(args)+1, len(args)+2)
	rows, err := r.sql.QueryContext(ctx, query, queryArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	assets := make([]*service.ImageStudioAsset, 0, filter.PageSize)
	for rows.Next() {
		asset, scanErr := scanImageStudioAssetListRow(rows)
		if scanErr != nil {
			return nil, 0, scanErr
		}
		assets = append(assets, asset)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	return assets, total, nil
}

func (r *imageStudioRepository) DeleteAsset(ctx context.Context, userID, id int64) (*service.ImageStudioAsset, error) {
	row := r.sql.QueryRowContext(ctx,
		`DELETE FROM image_studio_assets AS a WHERE a.id = $1 AND a.user_id = $2
		 RETURNING a.id, a.job_id, a.user_id, a.asset_index, a.file_name, a.mime_type, a.width, a.height,
		 a.bytes, a.requested_size, a.actual_size, a.model, a.quality, a.output_format, a.revised_prompt, a.upscaled, a.created_at`,
		id, userID)
	asset, err := scanImageStudioAssetRow(row)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, service.ErrImageStudioAssetNotFound
		}
		return nil, err
	}
	return asset, nil
}

func (r *imageStudioRepository) listJobAssets(ctx context.Context, jobID int64) ([]service.ImageStudioAsset, error) {
	rows, err := r.sql.QueryContext(ctx,
		`SELECT `+imageStudioAssetColumns+` FROM image_studio_assets a WHERE a.job_id = $1 ORDER BY a.asset_index ASC, a.id ASC`,
		jobID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	assets := []service.ImageStudioAsset{}
	for rows.Next() {
		asset, scanErr := scanImageStudioAssetRow(rows)
		if scanErr != nil {
			return nil, scanErr
		}
		assets = append(assets, *asset)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return assets, nil
}

const imageStudioTemplateColumns = `id, user_id, name, prompt, tags, params, favorite, use_count, last_used_at, created_at, updated_at`

func scanImageStudioTemplateRow(scanner imageStudioJobScanner) (*service.ImageStudioTemplate, error) {
	var (
		tmpl      service.ImageStudioTemplate
		tagsRaw   []byte
		paramsRaw []byte
		lastUsed  sql.NullTime
	)
	err := scanner.Scan(
		&tmpl.ID, &tmpl.UserID, &tmpl.Name, &tmpl.Prompt, &tagsRaw, &paramsRaw,
		&tmpl.Favorite, &tmpl.UseCount, &lastUsed, &tmpl.CreatedAt, &tmpl.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	if len(tagsRaw) > 0 {
		_ = json.Unmarshal(tagsRaw, &tmpl.Tags)
	}
	if tmpl.Tags == nil {
		tmpl.Tags = []string{}
	}
	if len(paramsRaw) > 0 {
		_ = json.Unmarshal(paramsRaw, &tmpl.Params)
	}
	if lastUsed.Valid {
		value := lastUsed.Time
		tmpl.LastUsedAt = &value
	}
	return &tmpl, nil
}

func marshalImageStudioTags(tags []string) string {
	if tags == nil {
		tags = []string{}
	}
	data, err := json.Marshal(tags)
	if err != nil {
		return "[]"
	}
	return string(data)
}

func (r *imageStudioRepository) CreateTemplate(ctx context.Context, tmpl *service.ImageStudioTemplate) (*service.ImageStudioTemplate, error) {
	if tmpl == nil {
		return nil, errors.New("nil image studio template")
	}
	row := r.sql.QueryRowContext(ctx, `
		INSERT INTO image_studio_prompt_templates (user_id, name, prompt, tags, params, favorite)
		VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6)
		RETURNING `+imageStudioTemplateColumns,
		tmpl.UserID, tmpl.Name, tmpl.Prompt, marshalImageStudioTags(tmpl.Tags), marshalImageStudioParams(tmpl.Params), tmpl.Favorite,
	)
	created, err := scanImageStudioTemplateRow(row)
	if err != nil {
		return nil, err
	}
	return created, nil
}

func (r *imageStudioRepository) GetTemplate(ctx context.Context, userID, id int64) (*service.ImageStudioTemplate, error) {
	row := r.sql.QueryRowContext(ctx,
		`SELECT `+imageStudioTemplateColumns+` FROM image_studio_prompt_templates WHERE id = $1 AND user_id = $2`, id, userID)
	tmpl, err := scanImageStudioTemplateRow(row)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, service.ErrImageStudioTemplateNotFound
		}
		return nil, err
	}
	return tmpl, nil
}

func (r *imageStudioRepository) ListTemplates(ctx context.Context, userID int64, filter service.ImageStudioTemplateFilter) ([]*service.ImageStudioTemplate, error) {
	rows, err := r.sql.QueryContext(ctx,
		`SELECT `+imageStudioTemplateColumns+` FROM image_studio_prompt_templates WHERE user_id = $1 ORDER BY updated_at DESC, id DESC`,
		userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	keyword := strings.ToLower(strings.TrimSpace(filter.Keyword))
	tagNeedle := strings.TrimSpace(filter.Tag)
	items := make([]*service.ImageStudioTemplate, 0)
	for rows.Next() {
		tmpl, scanErr := scanImageStudioTemplateRow(rows)
		if scanErr != nil {
			return nil, scanErr
		}
		if filter.Favorite != nil && tmpl.Favorite != *filter.Favorite {
			continue
		}
		if keyword != "" {
			matched := strings.Contains(strings.ToLower(tmpl.Name), keyword) ||
				strings.Contains(strings.ToLower(tmpl.Prompt), keyword)
			if !matched {
				for _, tag := range tmpl.Tags {
					if strings.Contains(strings.ToLower(tag), keyword) {
						matched = true
						break
					}
				}
			}
			if !matched {
				continue
			}
		}
		if tagNeedle != "" {
			matched := false
			for _, tag := range tmpl.Tags {
				if strings.EqualFold(strings.TrimSpace(tag), tagNeedle) {
					matched = true
					break
				}
			}
			if !matched {
				continue
			}
		}
		items = append(items, tmpl)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	switch filter.Sort {
	case "used":
		sort.SliceStable(items, func(i, j int) bool {
			if items[i].UseCount != items[j].UseCount {
				return items[i].UseCount > items[j].UseCount
			}
			if items[i].LastUsedAt != nil && items[j].LastUsedAt != nil && !items[i].LastUsedAt.Equal(*items[j].LastUsedAt) {
				return items[i].LastUsedAt.After(*items[j].LastUsedAt)
			}
			if (items[i].LastUsedAt != nil) != (items[j].LastUsedAt != nil) {
				return items[i].LastUsedAt != nil
			}
			return items[i].UpdatedAt.After(items[j].UpdatedAt)
		})
	case "name":
		sort.SliceStable(items, func(i, j int) bool {
			return strings.ToLower(items[i].Name) < strings.ToLower(items[j].Name)
		})
	}
	return items, nil
}

func (r *imageStudioRepository) UpdateTemplate(ctx context.Context, tmpl *service.ImageStudioTemplate) (*service.ImageStudioTemplate, error) {
	if tmpl == nil {
		return nil, errors.New("nil image studio template")
	}
	row := r.sql.QueryRowContext(ctx, `
		UPDATE image_studio_prompt_templates
		SET name = $3, prompt = $4, tags = $5::jsonb, params = $6::jsonb, favorite = $7, updated_at = NOW()
		WHERE id = $1 AND user_id = $2
		RETURNING `+imageStudioTemplateColumns,
		tmpl.ID, tmpl.UserID, tmpl.Name, tmpl.Prompt, marshalImageStudioTags(tmpl.Tags), marshalImageStudioParams(tmpl.Params), tmpl.Favorite,
	)
	updated, err := scanImageStudioTemplateRow(row)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, service.ErrImageStudioTemplateNotFound
		}
		return nil, err
	}
	return updated, nil
}

func (r *imageStudioRepository) DeleteTemplate(ctx context.Context, userID, id int64) (bool, error) {
	result, err := r.sql.ExecContext(ctx,
		`DELETE FROM image_studio_prompt_templates WHERE id = $1 AND user_id = $2`, id, userID)
	if err != nil {
		return false, err
	}
	affected, err := result.RowsAffected()
	if err != nil {
		return false, err
	}
	return affected > 0, nil
}

func (r *imageStudioRepository) MarkTemplateUsed(ctx context.Context, userID, id int64) error {
	result, err := r.sql.ExecContext(ctx, `
		UPDATE image_studio_prompt_templates
		SET use_count = use_count + 1, last_used_at = NOW()
		WHERE id = $1 AND user_id = $2`, id, userID)
	if err != nil {
		return err
	}
	if affected, err := result.RowsAffected(); err == nil && affected == 0 {
		return service.ErrImageStudioTemplateNotFound
	}
	return nil
}
