ALTER TABLE users ADD COLUMN IF NOT EXISTS is_super_admin BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE users SET is_super_admin = TRUE
WHERE id = (
    SELECT id FROM users WHERE role = 'admin' AND status = 'active' AND deleted_at IS NULL
    ORDER BY created_at, id LIMIT 1
) AND NOT EXISTS (SELECT 1 FROM users WHERE is_super_admin AND deleted_at IS NULL);
