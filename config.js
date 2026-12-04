/* ============================================================
   사건 수첩 · Case Notebook — 설정 파일
   ------------------------------------------------------------
   1) Supabase 프로젝트의 Project URL 과 anon public 키를 아래에 넣습니다.
   2) 두 값이 비어 있으면 앱은 자동으로 "데모 모드"(이 브라우저에만 저장)로
      실행됩니다. 키를 넣으면 로그인·실시간 공유·사진 업로드가 켜집니다.
   3) service_role 키는 절대 넣지 마세요. anon 키만 사용합니다.
   ============================================================ */

window.CASEBOOK_CONFIG = {
  // 예: "https://abcdefghijklmno.supabase.co"
  supabaseUrl: "",

  // 예: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...."
  supabaseAnonKey: "",

  // 아이디를 내부 이메일로 매핑할 때 쓰는 도메인 (실제 메일함이 아니어도 됩니다)
  emailDomain: "casebook.app",

  // 앱 이름 (브라우저 제목 등에 사용)
  appName: "사건 수첩"
};
