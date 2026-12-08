-- 0021_command_scale_indexes.sql
-- Review links are looked up by calendar: the newest live link, the newest
-- answered link, the newer-link check on the client review page, and the
-- overview's waiting-on-client test. portal_tokens had no index on artifact_id,
-- so each lookup scanned every link ever minted (links are never deleted), and
-- the overview did that once per calendar.

create index if not exists portal_tokens_calendar_artifact_idx
  on command.portal_tokens (artifact_id, created_at desc)
  where purpose = 'approval' and artifact_kind = 'calendar';
