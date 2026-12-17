package repository

import (
	"context"
	"database/sql"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/Wei-Shaw/sub2api/internal/service"
	"github.com/lib/pq"
	"github.com/stretchr/testify/require"
)

func newMockImageStudioRepo(t *testing.T) (*imageStudioRepository, sqlmock.Sqlmock, func()) {
	t.Helper()
	db, mock, err := sqlmock.New()
	require.NoError(t, err)
	return newImageStudioRepositoryWithSQL(db, db), mock, func() { require.NoError(t, mock.ExpectationsWereMet()) }
}

func TestImageStudioRepoCreateAndGetJob(t *testing.T) {
	repo, mock, done := newMockImageStudioRepo(t)
	defer done()
	now := time.Now().UTC().Truncate(time.Second)
	jobColumns := []string{
		"id", "user_id", "api_key_id", "api_key_name", "status", "mode", "model", "prompt", "params", "input_files",
		"client_ip", "error_message", "warning", "duration_ms", "queue_owner", "queue_lease_until", "attempts",
		"started_at", "finished_at", "created_at", "updated_at",
	}
	mock.ExpectQuery("INSERT INTO image_studio_jobs").
		WithArgs(int64(7), int64(11), "key", service.ImageStudioStatusQueued, service.ImageStudioModeGenerate,
			"gpt-image-2", "draw a cat", sqlmock.AnyArg(), sqlmock.AnyArg(), "203.0.113.9").
		WillReturnRows(sqlmock.NewRows(jobColumns).AddRow(
			int64(1), int64(7), int64(11), "key", "queued", "generate", "gpt-image-2", "draw a cat",
			[]byte(`{"model":"gpt-image-2","count":1,"size":"1024x1024"}`), []byte(`[]`),
			"203.0.113.9", "", "", int64(0), "", int64(0), 0, nil, nil, now, now,
		))
	created, err := repo.CreateJob(context.Background(), &service.ImageStudioJob{
		UserID: 7, APIKeyID: 11, APIKeyName: "key", Status: service.ImageStudioStatusQueued,
		Mode: service.ImageStudioModeGenerate, Model: "gpt-image-2", Prompt: "draw a cat",
		Params: service.ImageStudioJobParams{Model: "gpt-image-2", Count: 1, Size: "1024x1024"}, ClientIP: "203.0.113.9",
	})
	require.NoError(t, err)
	require.Equal(t, int64(1), created.ID)
	require.Equal(t, "1024x1024", created.Params.Size)

	mock.ExpectQuery("SELECT id, user_id").WithArgs(int64(1), int64(7)).
		WillReturnRows(sqlmock.NewRows(jobColumns).AddRow(
			int64(1), int64(7), int64(11), "key", "succeeded", "generate", "gpt-image-2", "draw a cat",
			[]byte(`{"model":"gpt-image-2","count":1,"size":"1024x1024"}`), []byte(`[]`),
			"", "", "", int64(1234), "", int64(0), 1, now, now, now, now,
		))
	assetColumns := []string{
		"id", "job_id", "user_id", "asset_index", "file_name", "mime_type", "width", "height", "bytes",
		"requested_size", "actual_size", "model", "quality", "output_format", "revised_prompt", "upscaled", "created_at",
	}
	mock.ExpectQuery("SELECT a.id").WithArgs(int64(1)).
		WillReturnRows(sqlmock.NewRows(assetColumns).AddRow(
			int64(9), int64(1), int64(7), 0, "assets/1/0.png", "image/png", 1024, 1024, int64(555),
			"1024x1024", "1024x1024", "gpt-image-2", "", "png", "", false, now,
		))
	job, err := repo.GetJob(context.Background(), 7, 1)
	require.NoError(t, err)
	require.Len(t, job.Assets, 1)
	require.Equal(t, "assets/1/0.png", job.Assets[0].FileName)
}

func TestImageStudioRepoListJobsLoadsAssets(t *testing.T) {
	repo, mock, done := newMockImageStudioRepo(t)
	defer done()
	now := time.Now().UTC().Truncate(time.Second)
	jobColumns := []string{
		"id", "user_id", "api_key_id", "api_key_name", "status", "mode", "model", "prompt", "params", "input_files",
		"client_ip", "error_message", "warning", "duration_ms", "queue_owner", "queue_lease_until", "attempts",
		"started_at", "finished_at", "created_at", "updated_at",
	}
	mock.ExpectQuery("SELECT COUNT").WithArgs(int64(7)).
		WillReturnRows(sqlmock.NewRows([]string{"count"}).AddRow(int64(1)))
	mock.ExpectQuery("SELECT id, user_id").
		WithArgs(int64(7), 20, 0).
		WillReturnRows(sqlmock.NewRows(jobColumns).AddRow(
			int64(3), int64(7), int64(11), "key", "succeeded", "generate", "gpt-image-2", "cat",
			[]byte(`{}`), []byte(`[]`), "", "", "", int64(10), "", int64(0), 1, now, now, now, now,
		))
	assetColumns := []string{
		"id", "job_id", "user_id", "asset_index", "file_name", "mime_type", "width", "height", "bytes",
		"requested_size", "actual_size", "model", "quality", "output_format", "revised_prompt", "upscaled", "created_at",
	}
	mock.ExpectQuery("SELECT a.id, a.job_id").
		WithArgs(pq.Array([]int64{3})).
		WillReturnRows(sqlmock.NewRows(assetColumns).AddRow(
			int64(8), int64(3), int64(7), 0, "assets/3/0.png", "image/png", 1024, 1024, int64(100),
			"", "1024x1024", "gpt-image-2", "", "png", "", false, now,
		))
	jobs, total, err := repo.ListJobs(context.Background(), 7, service.ImageStudioJobFilter{Page: 1, PageSize: 20})
	require.NoError(t, err)
	require.Equal(t, int64(1), total)
	require.Len(t, jobs, 1)
	require.Len(t, jobs[0].Assets, 1)
	require.Equal(t, "assets/3/0.png", jobs[0].Assets[0].FileName)
}

func TestImageStudioRepoListAssetsJoin(t *testing.T) {
	repo, mock, done := newMockImageStudioRepo(t)
	defer done()
	now := time.Now().UTC().Truncate(time.Second)
	mock.ExpectQuery("SELECT COUNT").WithArgs(int64(7), "%cat%", "gpt-image-2").
		WillReturnRows(sqlmock.NewRows([]string{"count"}).AddRow(int64(1)))
	columns := []string{
		"id", "job_id", "user_id", "asset_index", "file_name", "mime_type", "width", "height", "bytes",
		"requested_size", "actual_size", "model", "quality", "output_format", "revised_prompt", "upscaled", "created_at",
		"prompt", "model", "params", "mode", "status",
	}
	mock.ExpectQuery("SELECT a.id").
		WithArgs(int64(7), "%cat%", "gpt-image-2", 16, 0).
		WillReturnRows(sqlmock.NewRows(columns).AddRow(
			int64(8), int64(3), int64(7), 0, "assets/3/0.png", "image/png", 2048, 1152, int64(100),
			"2048x1152", "2048x1152", "gpt-image-2", "", "png", "", false, now,
			"a cat", "gpt-image-2", []byte(`{"count":1,"aspect_ratio":"16:9","tier":"2K"}`), "generate", "succeeded",
		))
	assets, total, err := repo.ListAssets(context.Background(), 7, service.ImageStudioAssetFilter{
		Page: 1, PageSize: 16, Keyword: "cat", Model: "gpt-image-2", Orientation: "landscape",
	})
	require.NoError(t, err)
	require.Equal(t, int64(1), total)
	require.Len(t, assets, 1)
	require.Equal(t, "a cat", assets[0].JobPrompt)
	require.NotNil(t, assets[0].JobParams)
	require.Equal(t, "2K", assets[0].JobParams.Tier)
}

func TestImageStudioRepoClaimAndComplete(t *testing.T) {
	repo, mock, done := newMockImageStudioRepo(t)
	defer done()
	now := time.Now().UTC().Truncate(time.Second)
	jobColumns := []string{
		"id", "user_id", "api_key_id", "api_key_name", "status", "mode", "model", "prompt", "params", "input_files",
		"client_ip", "error_message", "warning", "duration_ms", "queue_owner", "queue_lease_until", "attempts",
		"started_at", "finished_at", "created_at", "updated_at",
	}
	leaseUntil := time.Now().Add(2 * time.Minute)
	mock.ExpectQuery("UPDATE image_studio_jobs").
		WithArgs("owner-1", leaseUntil.Unix()).
		WillReturnRows(sqlmock.NewRows(jobColumns).AddRow(
			int64(2), int64(7), int64(11), "key", "running", "generate", "gpt-image-2", "cat",
			[]byte(`{}`), []byte(`[]`), "", "", "", int64(0), "owner-1", leaseUntil.Unix(), 1, now, nil, now, now,
		))
	claimed, err := repo.ClaimNextQueuedJob(context.Background(), "owner-1", leaseUntil)
	require.NoError(t, err)
	require.Equal(t, int64(2), claimed.ID)

	mock.ExpectExec("UPDATE image_studio_jobs").
		WithArgs(int64(2), "owner-1", service.ImageStudioStatusSucceeded, "", "partial", int64(900)).
		WillReturnResult(sqlmock.NewResult(0, 1))
	ok, err := repo.CompleteJob(context.Background(), 2, "owner-1", service.ImageStudioJobCompletion{
		Status: service.ImageStudioStatusSucceeded, Warning: "partial", DurationMS: 900,
	})
	require.NoError(t, err)
	require.True(t, ok)

	mock.ExpectExec("UPDATE image_studio_jobs").
		WithArgs(int64(1234), "recovered").
		WillReturnResult(sqlmock.NewResult(0, 2))
	count, err := repo.MarkStaleRunningFailed(context.Background(), time.Unix(1234, 0), "recovered")
	require.NoError(t, err)
	require.Equal(t, int64(2), count)
}

func TestImageStudioRepoTemplates(t *testing.T) {
	repo, mock, done := newMockImageStudioRepo(t)
	defer done()
	now := time.Now().UTC().Truncate(time.Second)
	cols := []string{"id", "user_id", "name", "prompt", "tags", "params", "favorite", "use_count", "last_used_at", "created_at", "updated_at"}
	mock.ExpectQuery("INSERT INTO image_studio_prompt_templates").
		WithArgs(int64(7), "风景", "山野", `["风景"]`, sqlmock.AnyArg(), false).
		WillReturnRows(sqlmock.NewRows(cols).AddRow(
			int64(4), int64(7), "风景", "山野", []byte(`["风景"]`), []byte(`{"model":"gpt-image-2","count":1}`), false, 0, nil, now, now,
		))
	created, err := repo.CreateTemplate(context.Background(), &service.ImageStudioTemplate{
		UserID: 7, Name: "风景", Prompt: "山野", Tags: []string{"风景"},
		Params: service.ImageStudioJobParams{Model: "gpt-image-2", Count: 1},
	})
	require.NoError(t, err)
	require.Equal(t, int64(4), created.ID)
	require.Equal(t, []string{"风景"}, created.Tags)

	mock.ExpectQuery("SELECT id, user_id").
		WithArgs(int64(7)).
		WillReturnRows(sqlmock.NewRows(cols).AddRow(
			int64(4), int64(7), "风景", "山野", []byte(`["风景","精选"]`), []byte(`{"model":"gpt-image-2","count":1}`), true, 2, now, now, now,
		))
	items, err := repo.ListTemplates(context.Background(), 7, service.ImageStudioTemplateFilter{Tag: "精选", Sort: "used"})
	require.NoError(t, err)
	require.Len(t, items, 1)
	require.True(t, items[0].Favorite)

	mock.ExpectExec("UPDATE image_studio_prompt_templates").
		WithArgs(int64(4), int64(7)).
		WillReturnResult(sqlmock.NewResult(0, 1))
	require.NoError(t, repo.MarkTemplateUsed(context.Background(), 7, 4))

	mock.ExpectExec("DELETE FROM image_studio_prompt_templates").
		WithArgs(int64(4), int64(7)).
		WillReturnResult(sqlmock.NewResult(0, 1))
	deleted, err := repo.DeleteTemplate(context.Background(), 7, 4)
	require.NoError(t, err)
	require.True(t, deleted)
}

var _ = sql.ErrNoRows
