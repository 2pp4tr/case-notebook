# 🔍 사건 수첩 · Case Notebook

획득한 단서를 모으고, 모두의 추론을 실시간으로 공유하는 **팀 사건 수첩**입니다.
크라임씬·TRPG·방탈출처럼 여럿이 같은 사건을 파고들 때 쓰도록 만들었습니다.

- 반응형 웹앱 + PWA (폰 홈 화면에 추가해 앱처럼 사용)
- 아이디 + 비밀번호 로그인 (이메일 주소 불필요)
- 사건 만들기 / 초대 코드로 참여
- 단서 보드: 발견 시각·장소·태그·중요도·사진 업로드, 사진 확대 보기
- 공유 추론: 메모 작성, 다른 메모·단서에 의견(댓글), **Supabase Realtime으로 새로고침 없이 반영**
- 빌드 도구 없음 → GitHub Pages에 그대로 올리면 끝

---

## 1. 폴더 구조

```
case-notebook/
├─ index.html            화면 뼈대 (로그인, 사건/단서/추론 뷰, 모달)
├─ style.css             다크 탐정 수첩 테마 + 반응형 레이아웃
├─ app.js                앱 로직 (Supabase 라이브 모드 + localStorage 데모 모드)
├─ config.js             ★ Supabase URL / anon key 를 넣는 곳
├─ manifest.json         PWA 매니페스트
├─ sw.js                 서비스 워커 (오프라인 캐시)
├─ icons/                앱 아이콘 (192/512/maskable/apple-touch/favicon)
├─ assets/demo-plan.svg  데모 사건에 들어가는 평면도 이미지
└─ supabase/
   └─ schema.sql         테이블·RLS·Realtime·Storage를 한 번에 만드는 SQL
```

`config.js`에 키를 넣지 않으면 **데모 모드**로 바로 실행됩니다.
데모 모드는 이 브라우저의 localStorage에만 저장되고, 다른 사람과 공유되지 않습니다.
(로그인 화면의 **“데모로 먼저 둘러보기”** 버튼으로 예시 사건을 볼 수 있습니다.)

---

## 2. Supabase 설정 (10분)

1. [supabase.com](https://supabase.com) 에서 새 프로젝트를 만듭니다.
2. 왼쪽 **SQL Editor** → **New query** → `supabase/schema.sql` **전체를 붙여 넣고 Run**.
   - 테이블 6개, RLS 정책, 실시간 publication, `clue-images` 버킷과 정책이 한 번에 생성됩니다.
3. **Authentication → Providers → Email** 에서
   - **Confirm email 을 끕니다.** (아이디를 `아이디@casebook.app` 으로 매핑해 쓰기 때문에 메일 확인을 사용하지 않습니다.)
   - 최소 비밀번호 길이는 6자 이상으로 두면 앱과 맞습니다.
4. **Project Settings → API** 에서
   - `Project URL` → `config.js` 의 `supabaseUrl`
   - `anon public` 키 → `config.js` 의 `supabaseAnonKey`
5. `config.js` 저장 후 다시 배포(또는 새로고침)하면 라이브 모드로 바뀝니다.

> ⚠️ **`service_role` 키는 절대 넣지 마세요.** 이 앱은 anon 키 + RLS 만으로 동작하도록 설계되어 있습니다.
> anon 키는 공개되어도 되는 키이고, 실제 접근 제어는 `schema.sql`의 RLS가 담당합니다.

### 로그인 방식

| 화면에서 입력 | 실제 처리 |
|---|---|
| 아이디 `chichi90` | `chichi90@casebook.app` 으로 Supabase Auth 가입/로그인 |
| 닉네임 `회색 코트` | `user_metadata.nickname` + `profiles.nickname` 에 저장, 단서·추론에 표시 |

- 아이디는 **영문·숫자(밑줄 허용) 3~20자**, 비밀번호는 6자 이상입니다.
- 같은 아이디는 대소문자 구분 없이 하나만 만들 수 있습니다.
- 이메일 주소는 실제로 발송되지 않으며, 메일함이 필요 없습니다.

---

## 3. 배포하기

### GitHub Pages (권장)

1. GitHub에 새 저장소를 만듭니다.
2. 이 폴더의 파일을 **저장소 루트에** 올립니다. (또는 `case-notebook/` 폴더째 올려도 됩니다. 모든 경로가 상대 경로입니다.)
3. 저장소 **Settings → Pages** → Source: **Deploy from a branch** → Branch: `main` / `(root)` → Save.
4. 1~2분 뒤 `https://<아이디>.github.io/<저장소>/` 에서 열립니다.
5. 폰에서 접속 → 브라우저 메뉴의 **홈 화면에 추가** (또는 앱 설정의 “앱으로 설치”).

### 집에서 미리 보기

`index.html`을 더블클릭하면 일부 브라우저에서 파일 직접 열기 제한 때문에 로그인/모듈이 동작하지 않을 수 있습니다.
간단한 로컬 서버를 쓰세요.

```bash
cd case-notebook
python3 -m http.server 8000
# http://localhost:8000
```

---

## 4. 데이터 구조와 권한

| 테이블 | 설명 |
|---|---|
| `profiles` | auth 사용자와 1:1, 아이디·닉네임 |
| `cases` | 사건(방). `invite_code`(6자리) 자동 생성, `owner_id` |
| `case_members` | 사건 참여자. 사건을 만들면 만든 사람이 `owner`로 자동 등록 |
| `clues` | 단서. 제목·설명·발견 시각/장소·태그 배열·중요도(1~5)·이미지 경로 |
| `memos` | 공유 추론. `clue_id`로 단서와 연결 가능 |
| `memo_comments` | 추론에 달리는 의견 |

**RLS 요약**

- `cases` / `clues` / `memos` / `memo_comments` : **그 사건의 멤버만** 읽기·쓰기
- 수정·삭제 : **작성자 본인 또는 사건 소유자**
- 초대 코드 참여는 `join_case(code)` 함수로만 가능 (비멤버는 사건 목록을 직접 조회할 수 없음)
- `profiles` : 로그인 사용자 읽기 가능, 본인 행만 쓰기

**Storage**

- 버킷 `clue-images` (public read), 경로 `{case_id}/{uuid}.jpg`
- 업로드/수정/삭제는 해당 사건 멤버만. 파일 10MB 이하, 이미지 MIME만 허용.
- public 버킷이라 **경로를 아는 사람은 사진을 볼 수 있습니다.**(검색에 노출되지는 않음)
  완전 비공개가 필요하면 버킷을 private으로 바꾸고 `getPublicUrl` 대신 `createSignedUrl`을 쓰도록 바꾸면 됩니다.

**Realtime**

- `clues`, `memos`, `memo_comments`가 `supabase_realtime` publication에 등록됩니다.
- 새 단서·추론·의견이 도착하면 목록에 즉시 추가되고 토스트로 알려 줍니다.

---

## 5. 문제 해결

| 증상 | 확인할 것 |
|---|---|
| 가입은 되는데 로그인이 안 됨 | Supabase **Confirm email** 이 켜져 있는지. 꺼야 합니다. |
| `Invalid login credentials` | 아이디/비밀번호 오타, 또는 그 아이디로 가입한 적이 없는지 |
| 사진 업로드 실패 (권한) | `schema.sql`의 Storage 정책이 실행됐는지, 파일이 10MB 이하인지 |
| 실시간 반영이 안 됨 | Supabase **Database → Replication** 에서 `clues`, `memos`, `memo_comments` 가 켜져 있는지 (schema.sql이 자동 등록) |
| 사건이 목록에 안 보임 | 그 사건의 멤버가 맞는지. 초대 코드로 참여해야 합니다. |
| 새로고침하면 로그인 풀림 | 브라우저 시크릿 모드/쿠키 차단 여부 |
| 사진이 깨져 보임 | 데모 모드에서 저장 공간이 가득 찬 경우 — 사진은 세션에만 유지됩니다 |

---

## 6. 커스터마이징 메모

- **앱 이름·색**: `style.css`의 `:root` 변수(`--amber`, `--bg` 등)와 `manifest.json`의 `name`.
- **아이디 도메인**: `config.js`의 `emailDomain` (기본 `casebook.app`).
- **중요도 단계**: `clues.importance` 1~5, 라벨은 `app.js`의 `setStamp()`.
- **단서 태그**: 쉼표로 구분해 입력 → `text[]` 로 저장.
- **다음에 붙이기 좋은 것**: 사건 보관(archive), 단서 타임라인, 인물 관계도, 초대 링크(코드 대신 URL), 푸시 알림.

---

## 7. 보안 체크리스트

- [x] anon 키만 사용 (service_role 금지)
- [x] 모든 테이블 RLS 활성화
- [x] 사건 멤버만 데이터 접근, 수정은 작성자/소유자만
- [x] Storage 업로드 경로를 사건 ID로 제한
- [x] 사용자 입력은 화면에 넣을 때 HTML 이스케이프
- [ ] 공개 서비스로 키울 때: 비밀번호 재설정, 신고/차단, 요청 빈도 제한 추가
