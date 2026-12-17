-- Existing spaces use the default icon and color until a manager customizes them.
ALTER TABLE plugin_spaces_space ADD COLUMN IF NOT EXISTS appearance jsonb;
