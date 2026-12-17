# Push Office Google 캘린더 검증 가이드

‘마이’에서 세 단계를 따로 선택한다.

1. **Google로 로그인**에서 계정 생성과 정보 이용 안내를 읽고 동의한다. 취소하면 기기에서만 사용한다. 로그인만 해도 캘린더 연결은 꺼져 있다.
2. **Google 일정 읽기**를 켜고 읽기를 허용한다. 거절해도 로그인 상태와 기기 일정이 유지된다. 읽기만 허용한 상태에서는 Google에 일정을 쓰지 않는다.
3. **선택한 일정 보내기**에서 제목과 시간을 확인한다. 첫 전송 때 전용 달력 관리에 동의해야 전송된다. ‘읽기만 유지’로 취소할 수 있다. 이후에도 매번 선택한 일정만 확인 후 전송한다. ‘이 기기에서 쓰기 중지’는 앱의 쓰기 동의와 전송 대기를 해제한다. Google 쪽 권한까지 철회하려면 읽기를 끄고 연결을 해제한다.

수동 동기화는 조회만 한다. 기기에서 삭제해도 Google에 등록한 일정은 남는다.

## Firebase Authentication으로 로그인

앱의 로그인 여부는 Firebase Authentication에서만 판단한다. Android 계정 선택기는 Google ID 인증 정보를 받아 기존 Firebase JS SDK에 넘긴다. Firebase 인증에 실패하면 로그인한 것으로 표시하지 않는다. 캘린더 접근 동의는 로그인 뒤 별도로 요청한다. ID 인증 정보와 캘린더 접근 토큰은 로그나 수동 백업에 남기지 않는다.

과거 버전의 일정 복구는 기기에 남아 있는 기본 Firebase 세션의 UID로 기존 Firestore 기록을 읽는다. 새 로그인은 같은 프로젝트의 이름이 지정된 SDK 인스턴스에서 처리해 저장된 이전 세션을 교체하지 않는다. 별도 복구 계정을 만들거나 기존 계정과 자동 병합하지 않는다. 기기 일정과 메모는 기기 단위로 유지하며 계정별로 분리하는 범위는 Google 일정과 전송 정보다.

## 빌드 연결과 검증 조건

- 2026-12-17 기준 Firebase Google 로그인 제공자, Android 패키지, Play 앱 서명 SHA-1 및 SHA-256, Calendar API 사용 설정을 확인했다. Google 데이터 액세스에 openid, calendar.events.readonly, calendar.app.created를 등록했다. 일정 읽기는 민감 범위로 표시됐다. OAuth 심사와 실제 계정 검증은 남아 있다.
- GitHub Actions는 Firebase 웹 SDK의 API 키를 저장소 Secret으로, 나머지 공개 설정 4개를 Variables로 읽는다. PR에서는 키를 전달하지 않는다. 앱에 번들되는 공개 설정이므로 서버 인증 정보로 사용하지 않는다. 서명 빌드는 설정이 하나라도 누락되면 중단한다.
- PR 화면 검증은 격리된 디버그 서명으로 실행한다. Google 계정 검증은 등록된 Play 서명과 일치하는 설치본에서 별도로 수행한다.

- 같은 Firebase 프로젝트에서 Google 로그인 제공자와 지원 이메일, 테스트 앱 등록 상태를 확인한다. 기존 JS SDK 설정인 `EXPO_PUBLIC_FIREBASE_API_KEY`, `EXPO_PUBLIC_FIREBASE_APP_ID`, `EXPO_PUBLIC_FIREBASE_PROJECT_ID`, `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN`을 빌드 변수로 연결한다. 공개 앱 설정만 사용한다. Admin SDK 키·OAuth 비밀값은 사용하지 않는다.
- [Firebase의 Android Google 로그인](https://firebase.google.com/docs/auth/android/google-signin) 및 [기존 Google 인증 정보를 이용한 JS SDK 로그인](https://firebase.google.com/docs/auth/web/google-signin)을 참조한다. 앱 계정이 생성될 수 있으므로 공개 전에 계정 삭제 경로와 개인정보 안내를 검토한다.


1. 승인된 테스트용 Google Cloud 프로젝트에서 Calendar API와 OAuth 동의 화면 상태를 확인한다. Android OAuth 클라이언트는 실제 패키지 `com.hebi96.pushOffice_app` 및 설치한 APK의 서명 인증서 SHA-1과 맞아야 한다. 테스트 빌드와 Play 앱 서명은 다를 수 있다.
2. 같은 프로젝트의 **웹 애플리케이션 클라이언트 ID**를 공개 빌드 변수 `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`로 번들 생성 시 전달한다. ID 누락 시 연결 안내만 표시하며 로컬 기능은 유지한다. 비밀값과 서비스 계정 파일은 앱에 넣지 않는다.
3. [Credential Manager](https://developer.android.com/identity/sign-in/credential-manager-siwg-implementation)로 로그인하고 별도 [AuthorizationClient](https://developer.android.com/identity/authorization) 동의를 받는다. [Calendar 권한](https://developers.google.com/workspace/calendar/api/auth)은 기본 달력 조회용 `calendar.events.readonly`와 전용 달력 생성·관리용 `calendar.app.created`다. 계정 혼선을 막기 위해 `openid`로 사용자 식별자를 대조한다.
4. 승인된 테스트 계정으로 아래 시나리오를 실행한다. 외부 공개 전 [민감 범위 검수](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification) 적용 여부, 도메인과 정책 링크, 각 범위 사용 이유와 시연 자료를 확인한다. 이 문서는 실제 설정·검수·배포 완료 증빙이 아니다.

## 데이터 경계

- Google에 보내는 일정 정보는 직접 확인한 제목과 날짜·시각·시간대다. 등록 시 중복 방지용 해시 ID도 전송한다. 로컬 알림 원문, 메모, 출처, 위치, 참석자, 회의 링크는 API 요청에 포함하지 않는다. 종료가 없는 일정은 전송 미리보기에 1시간으로 표시한다. 반복 원본과 예외가 있는 시리즈는 기기에서 관리한다.
- 전용 달력은 처음 전송할 때 만든다. 달력 ID와 일정 연결 정보는 계정별로 이 기기에 보관한다. 다른 기기에서 만든 전용 달력 자동 탐색, Google 원격 삭제, Google 변경의 기기 데이터 반영은 지원하지 않는다.
- Google 캘린더 접근 토큰은 네이티브 메모리에서만 사용한다. Firebase SDK의 세션과 별도로 연결 동의는 앱 저장소에, 전송 대기는 일정 ID로만 남긴다. 백업에는 포함하지 않는다. 다른 기기 복원 또는 앱 재설치 시 기존 Google 전용 달력과의 연결이 자동 복구되지 않는다.
- 계정별 일정 연결표는 재연결 시 이중 등록 방지를 위해 유지한다. 로그아웃은 프로필과 조회 결과를 지우고 대기 전송을 중단한다. 연결 해제는 기기에서 연결을 끈 뒤 Google 권한을 철회한다. 철회 실패 시 Google 계정의 서드 파티 앱 연결도 확인한다.

## 첫 통합 검증

- 계정 선택 취소와 Firebase 로그인 실패 시 비로그인 상태를 유지한다. 로그인 전후 이전 버전의 복구 대상이 변경되지 않는지 확인한다. 앱 재시작 시 Firebase 세션을 확인하고 로그아웃 후 다시 열어 연결 화면과 대기 건수가 남지 않는지 점검한다.

- 알림과 메모에서 만든 일정은 개별 선택과 전체 선택 모두 전송용 제목을 비운다. 출처 조회가 실패해도 직접 입력해야 한다. 출처를 제외한 백업 복원 뒤에도 입력 원문이 비어 있는 일정은 전송용 제목이 자동 입력되지 않아야 한다. 기기 일정 제목과 입력 원문은 수정하지 않는다.
- Google에서 전용 달력을 삭제한 뒤 수동 동기화를 실행한다. 기본 달력은 계속 표시되고, 조회만으로 새 달력을 생성하지 않는지 확인한다. 새 달력에 등록을 확정하면 기존 달력을 다시 조회하고, 여전히 없다면 새 달력을 만들어 선택한 일정만 등록한다. 기존 달력이 복구되면 전송을 멈추고 다시 확인한다.

- QA-09. 비로그인 일정 저장 후 로그인만 하고 Google 일정이 나타나지 않는지 확인한다. 읽기 거절 → 허용 → 전송 시 ‘읽기만 유지’ 순으로 확인한다. 쓰기 거절 후 조회가 유지되고 전송 대기와 원격 일정이 생기지 않아야 한다. 쓰기 허용 후 중지하면 다음 전송 시 다시 동의를 받는다. 계정·건수·수정한 전송 제목과 시간을 확인하고 테스트 일정만 보낸다. 월말 주간과 종일 일정의 날짜를 확인한다. 같은 일정을 다시 보내고 변경한 일정도 전송해 한 건만 남는지 확인한다.
- QA-10. 네트워크 중단 후 전송 대기, 직접 재선택, 응답 유실 후 재시도를 확인한다. Google에서 먼저 변경 또는 삭제 후 기기에서 수정 전송하면 충돌 안내와 원격 원본 보존을 확인한다. 토큰 만료 후 재승인, 계정 A 연결 해제 후 계정 B 로그인 시 A의 일정·전송 대기가 노출되지 않는지 검증한다.
- 증빙에는 설치 버전·SHA·기기·재현 순서·결과를 남긴다. 테스트 전용 일정만 사용하고 계정 화면을 가린다. Android 서명과 승인된 테스트 계정으로 확인하기 전에는 실제 연동 성공으로 기록하지 않는다.

## OAuth 브랜딩 페이지

- 소개 https://pushoffice-app.firebaseapp.com/ · 개인정보처리방침 https://pushoffice-app.firebaseapp.com/privacy/
- 게시 전에 `docs/privacy/index.html`을 `firebase-site/privacy/index.html`로 복사한다. 이 사본은 Git에서 제외된다. 원본과 사본의 SHA-256이 일치하고 `firebase-site`에 소개용 `index.html`과 정책용 `privacy/index.html` 두 파일만 있는지 확인한다.
- 승인된 게시에만 `firebase deploy --config firebase.hosting.json --only hosting --project pushoffice-app`을 사용한다. 두 주소 모두 로그인 없이 열리고 소개에서 정책 및 계정 삭제 안내로 이동하는지 확인한다.
