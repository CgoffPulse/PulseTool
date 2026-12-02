-- 0019_command_client_review_links.sql
-- Review links: named client contacts (records, never logins), hashed
-- single-recipient tokens carrying a frozen snapshot, and an immutable verdict.

-- Larry prefers a text, so a contact needs no email.
alter table command.client_users alter column email drop not null;

alter table command.portal_tokens
  alter column token drop not null,
  add column token_hash text unique,
  add column snapshot jsonb,
  add column minted_by text,
  add column built_by text,
  add column revoked_at timestamptz;

-- Raw tokens are never stored for review links.
alter table command.portal_tokens
  add constraint portal_tokens_review_ck check (
    purpose <> 'approval'
    or (
      token_hash is not null
      and snapshot is not null
      and minted_by is not null
      and artifact_kind is not null
      and artifact_id is not null
      and token is null
    )
  );

create table command.review_verdicts (
  id uuid primary key default gen_random_uuid(),
  portal_token_id uuid not null unique references command.portal_tokens(id) on delete restrict,
  verdict text not null check (verdict in ('approved', 'changes_requested')),
  responder_name text not null check (length(btrim(responder_name)) > 0),
  note text,
  responded_at timestamptz not null default now(),
  responder_ip text,
  responder_user_agent text,
  created_at timestamptz not null default now()
);

-- One verdict per link (unique above), and it never changes afterwards.
-- Triggers, not rules: a DO INSTEAD NOTHING rule breaks the foreign key's
-- referential integrity query, so every portal_tokens delete failed, and
-- rules never covered TRUNCATE. A link that has a verdict cannot be deleted
-- (on delete restrict above); a link without one deletes normally.
create function command.review_verdicts_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'review_verdicts is append-only'
    using errcode = 'restrict_violation',
          hint = 'A client verdict is a permanent record. Revoke the link instead.';
end;
$$;

create trigger review_verdicts_no_update_or_delete
  before update or delete on command.review_verdicts
  for each row execute function command.review_verdicts_append_only();

create trigger review_verdicts_no_truncate
  before truncate on command.review_verdicts
  for each statement execute function command.review_verdicts_append_only();
