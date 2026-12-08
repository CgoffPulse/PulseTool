-- 0018_public_calendar_shape.sql
-- Calendar shape for client review: monthly vs campaign calendars, multi-platform
-- posts, a DAM path on posts, and assets that may exist without a shoot.
-- Posts have deliberately no "added after review" flag: that is derived from
-- snapshot membership.

create type public.calendar_kind as enum ('monthly', 'campaign');

alter table public.months
  add column kind public.calendar_kind not null default 'monthly',
  add column name text,
  add column range_start date,
  add column range_end date,
  add column anchor_date date,
  add column sent_at timestamptz,
  add column built_by text,
  add column review_due_day int not null default 20,
  add column linear_warning text;

-- A client may now have several calendars in one month (monthly + campaigns);
-- only one monthly calendar per client and month.
alter table public.months drop constraint months_client_id_month_key;
create unique index months_monthly_client_month_uq on public.months (client_id, month) where kind = 'monthly';

-- `month` stays not null. A campaign stores the first day of its range_start
-- month there so existing readers of `month` keep working.
alter table public.months
  add constraint months_shape_ck check (
    kind <> 'campaign'
    or (
      name is not null
      and range_start is not null
      and range_end is not null
      and anchor_date is not null
      and range_end >= range_start
    )
  );

alter table public.posts add column dam_path text;

create table public.post_platforms (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  platform text not null,
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (post_id, platform)
);

alter table public.assets alter column shoot_id drop not null;
