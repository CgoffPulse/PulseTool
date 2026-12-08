-- 0020_public_assets_post_index.sql
-- Uploaded creative is looked up by post (snapshot build, planning grid),
-- and assets had no index on post_id.

create index if not exists assets_post_idx on public.assets (post_id);
