-- ============================================================================
--  사건 수첩 · Case Notebook — Supabase 스키마 (v2 · TRPG 운영자/사건 파일)
--  Supabase Dashboard → SQL Editor 에 이 파일 전체를 붙여 넣고 [Run] 한 번이면 됩니다.
--  다시 실행해도 정책·함수·버킷이 중복 생성되지 않도록 작성했습니다.
--  (v1을 이미 실행한 프로젝트라면 그대로 다시 실행하면 case_files 테이블·정책·버킷만 추가됩니다)
--
--  준비물 체크
--   1) Authentication → Providers → Email → "Confirm email" 을 꺼 주세요.
--      (아이디를 user@casebook.app 형태로 매핑해 쓰기 때문에 메일 확인을 쓰지 않습니다)
--   2) 이 스크립트는 아래를 만듭니다.
--      · 테이블: profiles, cases, case_members, clues, memos, memo_comments, case_files
--      · RLS 정책: 사건 참여자만 읽기/쓰기,
--                  사건 정보·사건 파일은 사건 소유자(운영자/GM)만 추가·수정·삭제
--      · 함수: 초대 코드 참여(join_case), 멤버/소유자 판별, 초대 코드 생성
--      · Realtime publication 등록
--      · Storage 버킷 clue-images(단서 사진) · case-files(사건 파일, public) + 업로드/삭제 정책
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 0. 공용 함수
-- ----------------------------------------------------------------------------

-- 6자리 초대 코드 (혼동하기 쉬운 0/O/1/I 제외)
create or replace function public.generate_invite_code()
returns text
language plpgsql
as $$
declare
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text := '';
  i int;
begin
  for i in 1..6 loop
    code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
  end loop;
  return code;
end;
$$;

-- updated_at 자동 갱신
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. 테이블
-- ----------------------------------------------------------------------------

-- 1-1. 프로필 (auth.users 와 1:1, 닉네임 보관)
create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  username   text unique not null,
  nickname   text not null default '',
  created_at timestamptz not null default now()
);

-- 1-2. 사건(방)
create table if not exists public.cases (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(btrim(title)) between 1 and 80),
  description text not null default '',
  invite_code text not null unique default public.generate_invite_code(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- 1-3. 사건 참여자
create table if not exists public.case_members (
  case_id   uuid not null references public.cases(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  role      text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (case_id, user_id)
);

-- 1-4. 단서
create table if not exists public.clues (
  id           uuid primary key default gen_random_uuid(),
  case_id      uuid not null references public.cases(id) on delete cascade,
  title        text not null check (char_length(btrim(title)) between 1 and 80),
  description  text not null default '',
  found_at     timestamptz,
  found_place  text not null default '',
  tags         text[] not null default '{}',
  importance   smallint not null default 3 check (importance between 1 and 5),
  image_path   text,
  created_by   uuid references auth.users(id) on delete set null,
  author_name  text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- 1-5. 공유 추론 메모
create table if not exists public.memos (
  id          uuid primary key default gen_random_uuid(),
  case_id     uuid not null references public.cases(id) on delete cascade,
  clue_id     uuid references public.clues(id) on delete set null,
  title       text not null default '',
  body        text not null check (char_length(btrim(body)) between 1 and 4000),
  created_by  uuid references auth.users(id) on delete set null,
  author_name text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- 1-6. 메모에 달리는 의견
create table if not exists public.memo_comments (
  id          uuid primary key default gen_random_uuid(),
  case_id     uuid not null references public.cases(id) on delete cascade,
  memo_id     uuid not null references public.memos(id) on delete cascade,
  body        text not null check (char_length(btrim(body)) between 1 and 500),
  created_by  uuid references auth.users(id) on delete set null,
  author_name text not null default '',
  created_at  timestamptz not null default now()
);

-- 1-7. 사건 파일 (운영자가 올리는 브리핑 자료: 이미지·PDF·문서)
--      실제 파일은 Storage 'case-files' 버킷에, 메타데이터만 여기에 저장합니다.
create table if not exists public.case_files (
  id          uuid primary key default gen_random_uuid(),
  case_id     uuid not null references public.cases(id) on delete cascade,
  file_path   text not null,
  file_name   text not null default '',
  mime_type   text not null default '',
  file_size   bigint not null default 0 check (file_size >= 0),
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);

-- 인덱스
create index if not exists cases_owner_idx        on public.cases(owner_id);
create index if not exists cases_invite_idx       on public.cases(invite_code);
create index if not exists members_user_idx       on public.case_members(user_id);
create index if not exists clues_case_idx         on public.clues(case_id, created_at desc);
create index if not exists memos_case_idx         on public.memos(case_id, created_at desc);
create index if not exists memos_clue_idx         on public.memos(clue_id);
create index if not exists comments_case_idx      on public.memo_comments(case_id, created_at);
create index if not exists comments_memo_idx      on public.memo_comments(memo_id, created_at);
create index if not exists case_files_case_idx    on public.case_files(case_id, created_at);

-- updated_at 트리거
drop trigger if exists cases_touch on public.cases;
create trigger cases_touch before update on public.cases
  for each row execute function public.touch_updated_at();

drop trigger if exists clues_touch on public.clues;
create trigger clues_touch before update on public.clues
  for each row execute function public.touch_updated_at();

drop trigger if exists memos_touch on public.memos;
create trigger memos_touch before update on public.memos
  for each row execute function public.touch_updated_at();

-- ----------------------------------------------------------------------------
-- 2. 가입 / 사건 생성 시 자동 처리
-- ----------------------------------------------------------------------------

-- 새 auth 사용자 → 프로필 자동 생성 (닉네임은 가입 시 metadata 로 전달)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_username text;
  v_nickname text;
begin
  v_username := coalesce(new.raw_user_meta_data ->> 'username', split_part(coalesce(new.email, ''), '@', 1));
  v_nickname := coalesce(nullif(new.raw_user_meta_data ->> 'nickname', ''), v_username);

  insert into public.profiles (id, username, nickname)
  values (new.id, v_username, v_nickname)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 사건을 만들면 만든 사람을 owner 멤버로 자동 등록
create or replace function public.handle_new_case()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.case_members (case_id, user_id, role)
  values (new.id, new.owner_id, 'owner')
  on conflict (case_id, user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_case_created on public.cases;
create trigger on_case_created
  after insert on public.cases
  for each row execute function public.handle_new_case();

-- ----------------------------------------------------------------------------
-- 3. 접근 판별 함수 (RLS 재귀 방지를 위해 security definer)
-- ----------------------------------------------------------------------------

create or replace function public.is_case_member(p_case uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.case_members m
    where m.case_id = p_case and m.user_id = auth.uid()
  );
$$;

create or replace function public.is_case_owner(p_case uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.cases c
    where c.id = p_case and c.owner_id = auth.uid()
  );
$$;

-- 작성자 본인 또는 사건 소유자만 수정/삭제
create or replace function public.can_manage_case_content(p_case uuid, p_author uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
     and (p_author = auth.uid() or public.is_case_owner(p_case));
$$;

-- 초대 코드로 참여 (비멤버는 cases 를 직접 읽을 수 없으므로 이 함수로만 참여)
-- 사용 예: supabase.rpc('join_case', { p_invite: 'K7QM2P' })
create or replace function public.join_case(p_invite text)
returns setof public.cases
language plpgsql
security definer
set search_path = public
as $$
declare
  v_case public.cases;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  select * into v_case
  from public.cases c
  where upper(c.invite_code) = upper(btrim(p_invite))
  limit 1;

  if v_case.id is null then
    raise exception 'INVITE_NOT_FOUND';
  end if;

  insert into public.case_members (case_id, user_id, role)
  values (v_case.id, auth.uid(), 'member')
  on conflict (case_id, user_id) do nothing;

  return query select c.* from public.cases c where c.id = v_case.id;
end;
$$;

-- 함수 실행 권한: 로그인 사용자만
revoke all on function public.is_case_member(uuid) from public;
revoke all on function public.is_case_owner(uuid) from public;
revoke all on function public.can_manage_case_content(uuid, uuid) from public;
revoke all on function public.join_case(text) from public;
revoke all on function public.generate_invite_code() from public;
grant execute on function public.is_case_member(uuid) to authenticated;
grant execute on function public.is_case_owner(uuid) to authenticated;
grant execute on function public.can_manage_case_content(uuid, uuid) to authenticated;
grant execute on function public.join_case(text) to authenticated;
grant execute on function public.generate_invite_code() to authenticated;

-- ----------------------------------------------------------------------------
-- 4. RLS 정책
-- ----------------------------------------------------------------------------
alter table public.profiles      enable row level security;
alter table public.cases         enable row level security;
alter table public.case_members  enable row level security;
alter table public.clues         enable row level security;
alter table public.memos         enable row level security;
alter table public.memo_comments enable row level security;
alter table public.case_files    enable row level security;

-- 4-1. profiles ---------------------------------------------------------------
drop policy if exists "profiles readable by members" on public.profiles;
create policy "profiles readable by members" on public.profiles
  for select to authenticated using (true);

drop policy if exists "profiles self insert" on public.profiles;
create policy "profiles self insert" on public.profiles
  for insert to authenticated with check (id = auth.uid());

drop policy if exists "profiles self update" on public.profiles;
create policy "profiles self update" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- 4-2. cases -----------------------------------------------------------------
drop policy if exists "cases readable by members" on public.cases;
create policy "cases readable by members" on public.cases
  for select to authenticated using (public.is_case_member(id));

drop policy if exists "cases insert own" on public.cases;
create policy "cases insert own" on public.cases
  for insert to authenticated with check (owner_id = auth.uid());

drop policy if exists "cases update by owner" on public.cases;
create policy "cases update by owner" on public.cases
  for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "cases delete by owner" on public.cases;
create policy "cases delete by owner" on public.cases
  for delete to authenticated using (owner_id = auth.uid());

-- 4-3. case_members ----------------------------------------------------------
drop policy if exists "members visible to members" on public.case_members;
create policy "members visible to members" on public.case_members
  for select to authenticated
  using (user_id = auth.uid() or public.is_case_member(case_id));

-- 사건 소유자가 자기 자신을 owner 로 등록(클라이언트 보조용, 트리거가 이미 처리)
drop policy if exists "owner can add self" on public.case_members;
create policy "owner can add self" on public.case_members
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and role = 'owner'
    and public.is_case_owner(case_id)
  );

drop policy if exists "members can leave" on public.case_members;
create policy "members can leave" on public.case_members
  for delete to authenticated
  using (user_id = auth.uid() or public.is_case_owner(case_id));

-- 4-4. clues -----------------------------------------------------------------
drop policy if exists "clues readable by members" on public.clues;
create policy "clues readable by members" on public.clues
  for select to authenticated using (public.is_case_member(case_id));

drop policy if exists "clues insert by members" on public.clues;
create policy "clues insert by members" on public.clues
  for insert to authenticated
  with check (public.is_case_member(case_id) and created_by = auth.uid());

drop policy if exists "clues update by author or owner" on public.clues;
create policy "clues update by author or owner" on public.clues
  for update to authenticated
  using (public.can_manage_case_content(case_id, created_by))
  with check (public.is_case_member(case_id));

drop policy if exists "clues delete by author or owner" on public.clues;
create policy "clues delete by author or owner" on public.clues
  for delete to authenticated
  using (public.can_manage_case_content(case_id, created_by));

-- 4-5. memos -----------------------------------------------------------------
drop policy if exists "memos readable by members" on public.memos;
create policy "memos readable by members" on public.memos
  for select to authenticated using (public.is_case_member(case_id));

drop policy if exists "memos insert by members" on public.memos;
create policy "memos insert by members" on public.memos
  for insert to authenticated
  with check (public.is_case_member(case_id) and created_by = auth.uid());

drop policy if exists "memos update by author or owner" on public.memos;
create policy "memos update by author or owner" on public.memos
  for update to authenticated
  using (public.can_manage_case_content(case_id, created_by))
  with check (public.is_case_member(case_id));

drop policy if exists "memos delete by author or owner" on public.memos;
create policy "memos delete by author or owner" on public.memos
  for delete to authenticated
  using (public.can_manage_case_content(case_id, created_by));

-- 4-6. memo_comments ---------------------------------------------------------
drop policy if exists "comments readable by members" on public.memo_comments;
create policy "comments readable by members" on public.memo_comments
  for select to authenticated using (public.is_case_member(case_id));

drop policy if exists "comments insert by members" on public.memo_comments;
create policy "comments insert by members" on public.memo_comments
  for insert to authenticated
  with check (public.is_case_member(case_id) and created_by = auth.uid());

drop policy if exists "comments update by author" on public.memo_comments;
create policy "comments update by author" on public.memo_comments
  for update to authenticated
  using (public.can_manage_case_content(case_id, created_by))
  with check (public.is_case_member(case_id));

drop policy if exists "comments delete by author or owner" on public.memo_comments;
create policy "comments delete by author or owner" on public.memo_comments
  for delete to authenticated
  using (public.can_manage_case_content(case_id, created_by));

-- 4-7. case_files (사건 파일) ------------------------------------------------
-- 읽기: 그 사건의 참여자
-- 추가·수정·삭제: 사건 소유자(운영자)만
-- (사건 정보(cases)의 추가·수정·삭제는 위 4-2의 정책대로 소유자만 가능합니다)
drop policy if exists "case files readable by members" on public.case_files;
create policy "case files readable by members" on public.case_files
  for select to authenticated using (public.is_case_member(case_id));

drop policy if exists "case files insert by owner" on public.case_files;
create policy "case files insert by owner" on public.case_files
  for insert to authenticated
  with check (
    public.is_case_owner(case_id)
    and uploaded_by = auth.uid()
  );

drop policy if exists "case files update by owner" on public.case_files;
create policy "case files update by owner" on public.case_files
  for update to authenticated
  using (public.is_case_owner(case_id))
  with check (public.is_case_owner(case_id));

drop policy if exists "case files delete by owner" on public.case_files;
create policy "case files delete by owner" on public.case_files
  for delete to authenticated
  using (public.is_case_owner(case_id));

-- ----------------------------------------------------------------------------
-- 5. Storage — clue-images 버킷
--    경로 규칙: {case_id}/{uuid}.jpg  (첫 폴더가 사건 ID)
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'clue-images', 'clue-images', true, 10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "clue images public read" on storage.objects;
create policy "clue images public read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'clue-images');

drop policy if exists "clue images member upload" on storage.objects;
create policy "clue images member upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'clue-images'
    and exists (
      select 1 from public.case_members m
      where m.user_id = auth.uid()
        and m.case_id::text = (storage.foldername(name))[1]
    )
  );

drop policy if exists "clue images member update" on storage.objects;
create policy "clue images member update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'clue-images'
    and owner = auth.uid()::text
  )
  with check (
    bucket_id = 'clue-images'
    and exists (
      select 1 from public.case_members m
      where m.user_id = auth.uid()
        and m.case_id::text = (storage.foldername(name))[1]
    )
  );

drop policy if exists "clue images member delete" on storage.objects;
create policy "clue images member delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'clue-images'
    and (
      owner = auth.uid()::text
      or exists (
        select 1 from public.cases c
        where c.owner_id = auth.uid()
          and c.id::text = (storage.foldername(name))[1]
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 5-2. Storage — case-files 버킷 (사건 파일/브리핑 자료)
--      경로 규칙: {case_id}/{uuid}.{ext}  (첫 폴더가 사건 ID)
--      읽기: public (경로를 아는 사람은 열람 가능, 검색에는 노출되지 않음)
--      쓰기/수정/삭제: 해당 사건의 소유자(운영자)만
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'case-files', 'case-files', true, 20971520,
  array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif',
    'application/pdf', 'text/plain', 'text/markdown', 'application/json',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/x-hwp', 'application/haansoft-hwp', 'application/haansoft-hwpx',
    'application/octet-stream'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "case files public read" on storage.objects;
create policy "case files public read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'case-files');

drop policy if exists "case files owner upload" on storage.objects;
create policy "case files owner upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'case-files'
    and exists (
      select 1 from public.cases c
      where c.owner_id = auth.uid()
        and c.id::text = (storage.foldername(name))[1]
    )
  );

drop policy if exists "case files owner update" on storage.objects;
create policy "case files owner update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'case-files'
    and exists (
      select 1 from public.cases c
      where c.owner_id = auth.uid()
        and c.id::text = (storage.foldername(name))[1]
    )
  )
  with check (
    bucket_id = 'case-files'
    and exists (
      select 1 from public.cases c
      where c.owner_id = auth.uid()
        and c.id::text = (storage.foldername(name))[1]
    )
  );

drop policy if exists "case files owner delete" on storage.objects;
create policy "case files owner delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'case-files'
    and exists (
      select 1 from public.cases c
      where c.owner_id = auth.uid()
        and c.id::text = (storage.foldername(name))[1]
    )
  );

-- ----------------------------------------------------------------------------
-- 6. Realtime — 새 단서/추론/의견/사건 파일이 새로고침 없이 도착하도록 등록
-- ----------------------------------------------------------------------------
alter table public.cases         replica identity full;
alter table public.case_members  replica identity full;
alter table public.clues         replica identity full;
alter table public.memos         replica identity full;
alter table public.memo_comments replica identity full;
alter table public.case_files    replica identity full;

do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  foreach t in array array['cases', 'clues', 'memos', 'memo_comments', 'case_files']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. 권한
-- ----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;

-- 확인용: 아래를 실행하면 정책이 잘 들어갔는지 볼 수 있습니다.
-- select tablename, policyname from pg_policies where schemaname = 'public' order by tablename;
