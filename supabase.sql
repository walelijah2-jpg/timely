-- Run once in Supabase: SQL Editor > New query > paste > Run.
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 24)
);
create table public.points (
  user_id uuid not null references public.profiles on delete cascade,
  day date not null,
  points int not null default 10,
  primary key (user_id, day)          -- one award per user per day
);
-- No policies: the app can only reach these tables through the functions below.
alter table public.profiles enable row level security;
alter table public.points enable row level security;

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name)
  values (new.id, coalesce(nullif(left(trim(new.raw_user_meta_data->>'name'), 24), ''), 'Player'));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

create function public.claim_daily_points(p_day date) returns void
language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'Africa/Lagos')::date;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_day is null or p_day < today - 1 or p_day > today then raise exception 'Day not allowed'; end if;
  insert into public.points (user_id, day) values (auth.uid(), p_day) on conflict do nothing;
end $$;

-- The week starts Monday, so the board resets by itself. Old points are kept.
create function public.leaderboard()
returns table (rank bigint, name text, points bigint, me boolean)
language sql security definer set search_path = '' as $$
  select rank() over (order by sum(pt.points) desc), pr.name, sum(pt.points), pr.id = auth.uid()
  from public.points pt join public.profiles pr on pr.id = pt.user_id
  where pt.day >= date_trunc('week', now() at time zone 'Africa/Lagos')::date
  group by pr.id, pr.name
  order by 3 desc, 2
  limit 100
$$;

revoke execute on function public.claim_daily_points(date), public.leaderboard() from public, anon;
grant execute on function public.claim_daily_points(date), public.leaderboard() to authenticated;
