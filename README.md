# 🔍 사건 수첩 · Case Notebook

TRPG 세션을 진행하며 **사건 파일과 브리핑 자료를 열고, 플레이어들이 찾은 단서와 추리를 한곳에 모으는 팀 사건 수첩**입니다.
크라임씬·TRPG·방탈출처럼 여럿이 같은 사건을 파고들 때 쓰도록 만들었습니다.

- 반응형 웹앱 + PWA (폰 홈 화면에 추가해 앱처럼 사용)
- 아이디 + 비밀번호 로그인 (이메일 주소 불필요)
- **사건 등록과 사건 파일(이미지·PDF·문서) 등록은 운영자(GM)만**, 참여자는 열람
- 단서 보드: 발견 시각·장소·태그·중요도·사진 업로드, 사진 확대 보기
- 공유 추론: 메모 작성, 다른 메모·단서에 의견(댓글), **Supabase Realtime으로 새로고침 없이 반영**
- 빌드 도구 없음 → GitHub Pages에 그대로 올리면 끝

---

## 1. 폴더 구조

```
case-notebook/
├─ index.html            화면 뼈대 (로그인, 사건 보관함, 사건 개요/사건 파일, 단서, 추론, 모달)
├─ style.css             다크 아카이브 테마 + 반응형 레이아웃
├─ app.js                앱 로직 (Supabase 라이브 모드 + localStorage/IndexedDB 데모 모드)
├─ config.js             ★ Supabase URL / anon key 를 넣는 곳
├─ manifest.json         PWA 매니페스트
├─ sw.js                 서비스 워커 (오프라인 캐시, CACHE 버전 관리)
├─ icons/                앱 아이콘 (192/512/maskable/apple-touch/favicon)
└─ supabase/
   └─ schema.sql         테이블·RLS·Realtime·Storage 버킷을 한 번에 만드는 SQL
```

`config.js`에 키를 넣지 않으면 **데모 모드**로 바로 실행됩니다.
데모 모드는 이 브라우저의 localStorage(기록)와 IndexedDB(사건 파일)에만 저장되고, 다른 사람과 공유되지 않습니다.
(로그인 화면의 **“데모로 먼저 둘러보기”** 버튼으로 빈 사건 보관함부터 시작할 수 있습니다.)

---

## 2. 운영자(GM)와 참여자

| 역할 | 누가 | 할 수 있는 일 |
|---|---|---|
| **운영자 · GM** | 사건을 등록한 사람 (`cases.owner_id`) | 사건 정보(이름·소개) 수정, **사건 파일 등록·삭제**, 사건 삭제, 초대 코드 공유 |
| **참여자** | 초대 코드로 들어온 사람 | 사건과 사건 파일 열람·확대·다운로드, 단서 기록, 공유 추론·의견 작성 |

- 화면에서는 사건 카드·사건 개요·단서/추론 상단에 **`운영자`** 배지가 표시됩니다.
- 운영자 전용 버튼(사건 정보 수정·사건 파일 등록·사건 삭제·파일 삭제)은 참여자에게 보이지 않습니다.
- 권한은 화면뿐 아니라 **Supabase RLS와 Storage 정책**에서도 강제됩니다. (아래 5장)

---

## 3. Supabase 설정 (10분)

1. [supabase.com](https://supabase.com) 에서 새 프로젝트를 만듭니다.
2. 왼쪽 **SQL Editor** → **New query** → `supabase/schema.sql` **전체를 붙여 넣고 Run**.
   - 테이블 7개, RLS 정책, 실시간 publication, `clue-images`·`case-files` 버킷과 정책이 한 번에 생성됩니다.
   - v1 스키마를 이미 실행한 프로젝트라면 다시 실행하기만 하면 `case_files`와 정책·버킷만 추가됩니다.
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

## 4. 사건 파일 올리기

- **새 사건 등록** 모달에서 사건 파일을 함께 고를 수 있고, 등록 후 **사건 개요 → 사건 파일 등록**으로 언제든 추가할 수 있습니다.
- 지원 형식: 이미지(JPG·PNG·WEBP·GIF·HEIC), PDF, TXT/MD, DOC/DOCX, PPT/PPTX, XLS/XLSX, CSV, JSON. 파일당 **20MB**까지.
- 참여자는 이미지 파일을 누르면 확대(라이트박스)해서 보고, PDF는 앱 안에서 바로 열람하거나 **새 탭에서 열기 / 다운로드**할 수 있습니다.
- 사건 파일은 단서 보드와 별개로, **사건 자체의 기본 자료** 영역에 표시됩니다.
- 사건 파일은 Storage `case-files` 버킷에, 메타데이터는 `case_files` 테이블에 저장됩니다.

---

## 5. 배포하기

### GitHub Pages (권장)

1. GitHub에 새 저장소를 만듭니다.
2. 이 폴더의 파일을 **저장소 루트에** 올립니다. (또는 `case-notebook/` 폴더째 올려도 됩니다. 모든 경로가 상대 경로입니다.)
3. 저장소 **Settings → Pages** → Source: **Deploy from a branch** → Branch: `main` / `(root)` → Save.
4. 1~2분 뒤 `https://<아이디>.github.io/<저장소>/` 에서 열립니다.
5. 폰에서 접속 → 브라우저 메뉴의 **홈 화면에 추가** (또는 앱 설정의 “앱으로 설치”).

> 파일을 수정해 다시 올릴 때는 `sw.js`의 `CACHE` 값과 `index.html` 끝의 `sw.js?v=` 값을 **함께 한 단계 올려 주세요.**
> 그러면 이미 앱을 열어 둔 폰도 다음 접속 때 새 워커를 받아 자동으로 한 번 새로고침하고 최신 화면으로 바뀝니다.

### 집에서 미리 보기

`index.html`을 더블클릭하면 일부 브라우저에서 파일 직접 열기 제한 때문에 로그인/모듈이 동작하지 않을 수 있습니다.
간단한 로컬 서버를 쓰세요.

```bash
cd case-notebook
python3 -m http.server 8000
# http://localhost:8000
```

---

## 6. 데이터 구조와 권한

| 테이블 | 설명 |
|---|---|
| `profiles` | auth 사용자와 1:1, 아이디·닉네임 |
| `cases` | 사건(방). `invite_code`(6자리) 자동 생성, `owner_id`(운영자) |
| `case_members` | 사건 참여자. 사건을 만들면 만든 사람이 `owner`로 자동 등록 |
| `case_files` | 사건 파일(브리핑 자료). 경로·파일명·MIME·크기·업로더 |
| `clues` | 단서. 제목·설명·발견 시각/장소·태그 배열·중요도(1~5)·이미지 경로 |
| `memos` | 공유 추론. `clue_id`로 단서와 연결 가능 |
| `memo_comments` | 추론에 달리는 의견 |

**RLS 요약**

- `cases` / `case_members` / `clues` / `memos` / `memo_comments` / `case_files` : **그 사건의 멤버만** 읽기
- **사건 정보(`cases`)** 추가·수정·삭제 : **사건 소유자(운영자)만**
- **사건 파일(`case_files`)** 추가·수정·삭제 : **사건 소유자(운영자)만**
- 단서·추론·의견 : 사건 멤버 누구나 작성, 수정·삭제는 **작성자 본인 또는 사건 소유자**
- 초대 코드 참여는 `join_case(code)` 함수로만 가능 (비멤버는 사건 목록을 직접 조회할 수 없음)
- `profiles` : 로그인 사용자 읽기 가능, 본인 행만 쓰기

**Storage**

- 버킷 `clue-images` (public read), 경로 `{case_id}/{uuid}.jpg` — 단서 사진, 사건 멤버 업로드
- 버킷 `case-files` (public read), 경로 `{case_id}/{uuid}.{ext}` — **사건 파일, 사건 소유자만 업로드·수정·삭제**
- 파일 크기: 단서 사진 10MB, 사건 파일 20MB. 허용 MIME 제한은 `schema.sql` 참고.
- public 버킷이라 **경로를 아는 사람은 파일을 볼 수 있습니다.**(검색에 노출되지는 않음)
  완전 비공개가 필요하면 버킷을 private으로 바꾸고 `getPublicUrl` 대신 `createSignedUrl`을 쓰도록 바꾸면 됩니다.

**Realtime**

- `clues`, `memos`, `memo_comments`, `case_files`가 `supabase_realtime` publication에 등록됩니다.
- 새 단서·추론·의견·사건 파일이 도착하면 목록에 즉시 반영되고 토스트로 알려 줍니다.

---

## 7. 문제 해결

| 증상 | 확인할 것 |
|---|---|
| 가입은 되는데 로그인이 안 됨 | Supabase **Confirm email** 이 켜져 있는지. 꺼야 합니다. |
| `Invalid login credentials` | 아이디/비밀번호 오타, 또는 그 아이디로 가입한 적이 없는지 |
| 사진 업로드 실패 (권한) | `schema.sql`의 Storage 정책이 실행됐는지, 파일이 10MB 이하인지 |
| 사건 파일 업로드가 안 됨 | **사건을 등록한 운영자 계정인지**, `case-files` 버킷·정책이 있는지, 파일이 20MB 이하인지 |
| 사건 파일이 목록에 안 보임 | v1 스키마를 쓰던 프로젝트라면 `schema.sql`을 다시 실행해 `case_files`를 추가했는지 |
| 실시간 반영이 안 됨 | Supabase **Database → Replication** 에서 `clues`, `memos`, `memo_comments`, `case_files` 가 켜져 있는지 (schema.sql이 자동 등록) |
| 사건이 목록에 안 보임 | 그 사건의 멤버가 맞는지. 초대 코드로 참여해야 합니다. |
| 새로고침하면 로그인 풀림 | 브라우저 시크릿 모드/쿠키 차단 여부 |
| 옛 화면이 계속 보임 | `sw.js`의 `CACHE` 버전을 올렸는지. 폰에서 앱을 지웠다 다시 추가하면 확실합니다. |
| 데모 모드에서 큰 사건 파일이 안 올라감 | 브라우저 저장 공간 한도 때문입니다. Supabase를 연결하면 20MB까지 저장됩니다. |

---

## 8. 커스터마이징 메모

- **앱 이름·색**: `style.css`의 `:root` 변수(`--amber`, `--bg` 등)와 `manifest.json`의 `name`.
- **아이디 도메인**: `config.js`의 `emailDomain` (기본 `casebook.app`).
- **중요도 단계**: `clues.importance` 1~5, 라벨은 `app.js`의 `setStamp()`.
- **단서 태그**: 쉼표로 구분해 입력 → `text[]` 로 저장.
- **사건 파일 제한**: `app.js`의 `FILE_MAX`(20MB)·`FILE_TYPES`, `schema.sql`의 버킷 `file_size_limit`·`allowed_mime_types`.
- **다음에 붙이기 좋은 것**: 사건 보관(archive), 단서 타임라인, 인물 관계도, 세션별 정리, 푸시 알림.

---

## 9. 보안 체크리스트

- [x] anon 키만 사용 (service_role 금지)
- [x] 모든 테이블 RLS 활성화
- [x] 사건 멤버만 데이터 접근, 사건 정보·사건 파일은 운영자만 수정
- [x] Storage 업로드 경로를 사건 ID로 제한, 사건 파일은 운영자만 업로드
- [x] 사용자 입력은 화면에 넣을 때 HTML 이스케이프
- [ ] 공개 서비스로 키울 때: 비밀번호 재설정, 신고/차단, 요청 빈도 제한 추가
