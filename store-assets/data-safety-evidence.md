# Push Office — Play 데이터 보안 저장 결과와 근거

## 알림 보관·채팅방 분류·사진 미리보기 변경분

**검증 상태는 확인 필요입니다.** 아래는 변경 코드와 출시 전 확인 항목입니다. 기존 배포본과 실제 Play Console 답변은 별도로 대조해야 합니다. 이 문서 수정으로 개인정보처리방침의 공개 여부, 새 시행일 또는 Play 제출 상태가 확정되지는 않습니다.

| 처리 범위 | 소스와 확인할 동작 |
| --- | --- |
| 알림 접근과 동의 | `InboxSettings.tsx`, `retention.ts`, `InboxSettings.kt`에서 Android 접근 권한, 허용 앱 선택, 앱 내 수집 동의를 구분합니다. 첫 동의 화면은 사진 미리보기 자동 저장과 채팅방 분류를 켠 상태로 제안합니다. 개별 해제·모두 해제·취소가 가능해야 하며, 동의 전에는 새 항목을 저장하지 않습니다. 업데이트만으로 기존 동의 범위를 넓히지 않습니다. |
| 대화 식별 | `ScheduleNotificationListener.kt`, `InboxAttachment.kt`, `InboxAttachmentPolicy.kt`에서 새 알림의 앱·대화 식별 정보와 제공되는 계정 구분 정보로 기기 내 해시값을 만들고 표시 이름을 함께 저장합니다. 동명 채팅방을 이름만으로 합치지 않고, 식별할 수 없는 알림과 구기록은 채팅방별 보기에서 ‘기타 알림’으로 유지합니다. |
| 사진 처리 | 허용 앱의 새 메시지 알림에서 읽을 수 있는 첨부 이미지만 축소해 앱 내부에 보관합니다. 아이콘·프로필 사진, 기존 대화 내역, 갤러리 전체를 가져오지 않습니다. 민감정보 규칙은 모든 표현이나 사진 속 정보를 검출할 수 없으므로 동의 화면에 위험을 안내합니다. |
| 내보내기와 권한 | 사용자가 직접 저장할 때만 별도 사본을 만듭니다. Android 10 이상은 [공유 미디어 저장소](https://developer.android.com/training/data-storage/shared/media?hl=ko)의 `Pictures/Push Office`, Android 8~9는 [시스템 파일 선택창](https://developer.android.com/training/data-storage/shared/documents-files?hl=ko)을 사용합니다. 갤러리 전체 읽기 권한 없이 작동하는지 확인합니다. 외부 저장소나 갤러리 동기화에서 처리될 수 있는 사본은 앱 내 정리 대상에서 제외됩니다. |
| 보관과 삭제 | `InboxRetention.kt`, `InboxSettings.kt`, `InboxStore.kt`의 기본값은 7일·용량 제한 없음입니다. 일수는 0·7·14·30·90·180·365, 용량은 0·10·50·100·500MB 중 각각 정하며 0은 해당 제한을 해제합니다. 일반 알림과 사진 용량을 합산합니다. 만료분을 먼저 지운 뒤 초과분은 오래된 순서로 지우며 미정리 기록도 포함합니다. |
| 동의 변경 | 각 선택 항목을 따로 끄면 새 수신분부터 해당 처리를 중지합니다. 기존 기록은 보관 기준을 따릅니다. 전체 알림 수집을 끄거나 접근 권한 철회가 확인되면 무제한 보관 중에도 일반 기록·대화 정보·사진 미리보기를 지웁니다. 앱을 닫아도 수집 설정은 유지됩니다. 직접 저장한 일정·메모와 내보낸 사진 사본은 남습니다. |
| 백업과 전송 | 일반 JSON 및 암호화 백업 양쪽에서 일반 알림 원문·채팅방 식별값 및 이름·사진 미리보기를 제외합니다. 사용자가 확정한 일정과 백업에 포함하기로 선택한 저장 메모에 알림 문구가 남을 수 있습니다. 사용자가 별도로 승인한 Google 캘린더 일정 전송과 수동 파일 내보내기도 확인합니다. |

### 출시 전 대조

1. [Google Play 사용자 데이터 정책](https://support.google.com/googleplay/android-developer/answer/10144311?hl=ko)에 따라 백그라운드 접근 범위, 사용 목적, 보관·삭제, 전송 여부를 앱에서 안내한 뒤 사용자가 명시적으로 동의하는지 확인합니다. 초기 표시, 취소, 뒤로가기, 기존 버전 업그레이드, 항목별 해제와 재동의를 각각 점검합니다.
2. [Google Play 데이터 보안 안내](https://support.google.com/googleplay/android-developer/answer/10787469?hl=ko)의 기기 내 처리와 외부 전송·공유 기준을 적용합니다. 실제 릴리스 빌드의 권한, SDK, 로그, 파일 저장·동기화, 다른 앱과의 데이터 전달 경로를 확인한 뒤 메시지·사진·식별자 등 관련 답변을 검토합니다.
3. 공개 방침과 스토어 사본의 문구와 일자를 재확인하고 실제 공개 URL, 앱 동의 화면, 각 활성 배포본의 동작 및 Console 신고 내용을 대조합니다. 아래 기록은 해당 시점의 증빙입니다.

## 2026-11-16 최신 기능·Play 데이터 보안 재점검 (게시 전 검증)

아래는 2026-11-03에 **저장되었다고 기록된** Console 답변의 최신 소스 정합성 점검입니다. 이 문서 작성 시에는 Play Console의 데이터 보안 양식 실시간 조회·저장 권한이 제공되지 않았으므로, **현재 Console의 답변을 수정하거나 재확인했다고 주장하지 않습니다.** 기존 기록은 아래에 보존합니다.

| 신규/변경 사항 | 소스 및 현재 확인 범위 | Play 데이터 보안 판단 |
| --- | --- | --- |
| 장소·회의 링크·메모 | `ScheduleRecord.kt`, `ScheduleStore.kt`, `QuickEntryActivity.kt`, `scheduleExtras.ts`; 앱 전용 SQLite에 저장하고 상세에서 수정·삭제 | 앱 서버로 자동 전송하는 코드가 확인되지 않음. **기기 내 저장 자체는 Play의 ‘수집(기기 밖으로 전송)’ 정의와 구분**. 실제 출시 AAB에서 타 SDK·외부 환경 설정을 재검증 |
| 홈 위젯·아침 브리핑 | `ScheduleWidgetProvider.kt`, `ReminderReceiver.kt`; **저장된 장소**를 사용자 위젯과 활성 브리핑에 조건부 표시 | 회의 링크·메모는 알림·위젯에 추가하지 않음. 다만 위젯·잠금화면에 장소가 보일 수 있으므로 개인정보처리방침에 명시 |
| 2026-11-16 당시 선택형 JSON 백업·복원 | `localBackupCodec.mjs`, `localBackupService.ts`, Android `LocalBackupDocuments.kt`; 사용자가 직접 파일 제공자/저장 위치 선택 | 파일에는 일정 제목·장소·회의 링크·메모·원문·설정이 포함될 수 있고 **암호화되지 않음**. 체크섬은 손상 검출용이며 암호화가 아님. 사용자가 Drive 등 원격 저장소 제공자를 선택한 경우 해당 제공자가 파일을 처리할 수 있음. 앱 자체 자동 업로드와 구별하여 실제 사용자 선택 경로를 Play 답변 검토 시 확인 |
| 외부 브리핑·기존 Firebase 복원 | `README.md`, `src/features/digest/digestService.ts`, `src/features/storage/legacyRecovery.ts` | CI의 `EXPO_NO_DOTENV=1`·실제 릴리스 빌드의 환경 변수/리소스·선택 기능 활성화 상태를 재검증해야 함. 기능이 활성화된 경우 기존 ‘진단·기기 ID만 수집’ 선언을 그대로 사용하는 것은 부정확할 수 있음 |
| ML Kit GenAI | `NanoClient.kt`와 Google ML Kit 공식 데이터 공개 | 사용 분석·진단 및 식별자 수집에 대한 기존 신고 필요성 유지. 본문·메모 원문을 ML Kit가 원격 수집한다고 **추측하지 않음** |

**변경 실행 결과:** 개인정보처리방침의 공개 소스 `docs/privacy/index.html`과 스토어 복사본 `store-assets/privacy-policy-draft.ko.html`을 2026-11-16 계약으로 동기화. Google Play 등록 양식, 트랙, AAB, 심사 제출은 변경하지 않음.

**Play Console 게시 직전 필수 읽기 확인:** 대상 버전의 AAB SHA-256·서명·패키지, 현재 Data safety 양식(데이터 유형/선택·필수/전송 암호화/수집·공유/삭제), 광고 신고, 공개 개인정보 URL, 배포 환경의 외부 연동 활성화 상태를 대조. 실제 UI 또는 인증된 API 결과를 확보하기 전에는 ‘Play 데이터 보안 확인 완료’로 처리하지 않음.

- Google Play 데이터 보안 양식 정의: https://support.google.com/googleplay/android-developer/answer/10787469
- Google ML Kit Android SDK 데이터 공개: https://developers.google.com/ml-kit/android-data-disclosure
- 공개 개인정보처리방침: https://hebi10.github.io/pushOffice_app/privacy/

---

**2026-11-03 역사적 기록:** 상태: **Play Console 데이터 보안 최종 저장 완료 · 검토 미전송**. 확인일: 2026-11-03. 앱: `com.hebi96.pushOffice_app`, 버전 `1.1.0`, 버전 코드 `3` (`app.json:5,22–24`)이다. 아래의 실제 저장 결과는 등록 담당자의 Console 확인에 따른다. 코드 감사와 SDK 공식 자료는 그 판단의 근거이며, 최종 AAB 및 기존 활성 배포 버전의 동작도 대조해야 한다.

## 이번 CI 빌드 범위와 실제 저장 결과

GitHub Actions 실행 [41588844929](https://github.com/hebi10/pushOffice_app/actions/runs/41588844929)는 마지막 확인 시 Gradle 진행 중이다. 이번 CI는 `EXPO_NO_DOTENV=1`이며 외부 브리핑 백엔드와 Firebase 환경값을 주입하지 않는다. 따라서 아래 저장 결과는 **해당 외부 기능이 구성되지 않은 이번 빌드**를 대상으로 한다. 소스에 선택 기능이 남아 있다는 사실과 실제 배포 환경에서 그 기능이 활성화되어 있다는 사실을 구별한다.

| 항목 | Console에 저장한 답변 |
| --- | --- |
| 수집 데이터 | 기기 또는 기타 ID, 진단 |
| 처리 | 수집, 공유 안 함, 임시 처리 아님, 필수 |
| 목적 | 분석(Analytics) |
| 전송 중 암호화 | 예 — 이번 빌드에서 활성인 ML Kit 공개 데이터 범위의 HTTPS 설명에 근거 |
| 새 계정 생성 / 외부 로그인 | 아니요 / 아니요 |
| 데이터 삭제 요청 배지 | 아니요 — 이메일 문의는 가능하나 운영자가 Google SDK 진단 삭제를 보장하는 경로는 없음 |
| 저장·제출 | 최종 저장 완료, 검토 미전송 |

공개 개인정보처리방침 [페이지](https://hebi10.github.io/pushOffice_app/privacy/)의 공개 브라우저 접근과 Console URL 저장을 확인했다. 지원 이메일 `asdlkj0104@gmail.com`도 저장·게시했다. 운영 주체는 GitHub hebi10의 Push Office 운영자다. main 게시 커밋은 [27cec8350052133916dd98978a280d40cc0fffd0](https://github.com/hebi10/pushOffice_app/commit/27cec8350052133916dd98978a280d40cc0fffd0)이다.

## 데이터 유형별 근거 및 조건부 기능

| 유형 | 수집 / 선택 여부 | 목적 | 근거 및 범위 |
| --- | --- | --- | --- |
| 기기 또는 기타 ID | **이번 빌드: 수집 / 필수 / 임시 처리 아님 / 공유 안 함** | 분석 | ML Kit GenAI의 식별자·설치 ID 공개. 홈/설정에서 SDK 준비 상태 자동 확인, 해당 SDK 경로를 끄는 설정 없음. 백엔드를 나중에 구성하면 선택적 `ownerId` 전송 및 앱 기능 목적도 재검토. |
| 진단 | **이번 빌드: 수집 / 필수 / 임시 처리 아님 / 공유 안 함** | 분석 | ML Kit의 기기·앱 정보, 지연 시간, API 설정, 입출력 크기, 기능 버전·이벤트·오류 코드·설정 언어. 임시 처리로 볼 보관 근거 없음. |
| 도시·관심 종목·뉴스 키워드 등 입력 설정 | **이번 CI: 외부 백엔드 미구성. 구성·직접 요청 시 선택적 전송** | 활성화 시 앱 기능 | 자유 입력은 ‘기타 사용자 제작 콘텐츠’가 가장 가까운 분류. 실제 위치로 제공된 도시는 ‘대략적인 위치’와 대조 필요. 기기 GPS 수집은 없음. |
| 이전 Firebase 사용자 ID·인증 관련 정보 | **이번 CI: Firebase 미구성. 설정 복구 시 조건부 처리** | 활성화 시 앱 기능·계정 복구 인증. 인증 서비스의 남용 방지 처리도 해당 가능 | Firebase가 구성되고 기존 사용 상태가 남아 있거나 재시도하는 경우 기존 사용자 복원 후 UID로 조회. 새 UI는 계정을 만들지 않음. 이전 사용자의 자동 복구 시도 가능성도 정책에 설명. |
| IP 주소 | **이번 CI의 미구성 외부 서버/이전 인증 경로에는 해당하지 않음. 활성화 시 처리** | 활성화 시 앱 기능, 요청 제한·보안 | 저장소 서버는 IP를 메모리의 요청 제한에 사용함. IP에서 위치를 유추하는 코드는 없음. 실제 인프라 로그 보관은 미확정. ML Kit 범위는 SDK 공식 자료에 따름. |

‘필수’는 모든 사용자가 같은 전송을 수행한다는 뜻이 아니라, 현재 앱에 해당 SDK 자동 진단 경로를 선택·거절하는 공통 제어가 없다는 판단이다. Google Play는 모든 사용자가 제공 여부를 선택할 수 있을 때에만 해당 유형을 ‘선택’으로 선언하도록 안내한다. 외부 기능을 나중에 구성하더라도 선택적 요청의 ID와 ML Kit 자동 처리의 ID를 같은 목적이라고 혼동하지 않는다.

## 수집·공유·보호 조치의 한계

- **‘수집 안 함’ 일괄 선택 불가.** 이번 빌드도 ML Kit 진단과 식별자를 수집한다.
- 이번 빌드에서 저장한 공유 안 함·전송 암호화 예는 ML Kit 공식 자료의 HTTPS·제삼자 미전달 및 외부 기능 미구성 범위에 근거한다. 모든 향후 구성·연동까지 같은 결론을 보장하지 않는다.
- 과거 감사 기준 외부 브리핑 URL의 HTTPS 강제는 없었다. PO-SEC-01의 새 코드에서는 HTTPS Cloud Functions/Cloud Run 주소, 기존 인증 계정 승인, 서버 공통 호출 제한, 최소 요청 본문을 적용한다. 기존 배포본 및 실제 운영 설정은 별도로 확인해야 하며, 백엔드 활성화 전 URL·처리자 관계·공유 예외·암호화 및 UID 해시/인증 정보 처리에 대한 Console 답변을 재검증해야 한다.
- 서버 코드가 도시·선택 유형을 로그에 남기므로 활성화된 외부 요청을 임시 처리로 일괄 선언할 수 없다. ML Kit·백엔드의 실제 보관 기간을 새로 약속하지 않는다.
- 공개 정책과 지원 이메일은 개인정보 문의 경로를 제공한다. 그러나 Google SDK 진단을 운영자가 삭제 보장하는 경로는 확인되지 않았고, 별도 서버 삭제 화면·계정 삭제 API도 없다. **Console 삭제 요청 배지는 아니요**로 저장했다. 수동 문의 경로와 삭제 보장·자동 기능은 구별한다.
- 크래시 스택 수집 근거가 없어 ‘크래시 로그’를 자동 추가하지 않는다. 공개된 기술 성능 항목은 ‘진단’으로 설명 가능하므로 ‘기타 앱 성능 데이터’를 중복 추가할 명확한 근거도 없다. ML Kit 사용 이벤트를 ‘앱 상호작용’으로 보는 것은 분류 해석이며, 앱의 사용자 탭 추적이 구현되었다는 근거는 아니다.
- 광고 SDK·광고 표시·광고 ID 사용 코드가 없다. 광고 포함 여부: **아니요**가 현재 구현과 부합한다. 독립 보안 심사·별도 로컬 암호화·모든 통신의 안전성을 입증한 것으로 표시하지 않는다.

## 코드 근거

| 확인 사항 | 소스 |
| --- | --- |
| SQLite 일정, 제목/시간/반복/알림/입력 원문 `sourceText` 저장 | `modules/push-office-native/android/src/main/java/expo/modules/pushoffice/ScheduleStore.kt:12–20,57–63` |
| 로컬 일정 수정·삭제 및 실제 알림 삭제 | `src/features/schedules/scheduleService.ts:42–58`, `app/schedule/[id].tsx:71`, `modules/push-office-native/android/src/main/java/expo/modules/pushoffice/ScheduleRuntime.kt` |
| 앱 설정·브리핑은 AsyncStorage, 무작위 UUID 생성·저장 | `src/features/storage/localStore.ts:9–11,95–109,114–129`, `src/features/storage/storageMode.ts:19–22` |
| 음성은 명시적 버튼, 기기 내 한국어 인식, 온라인 대체 없음; 오디오 파일 저장/전송 코드 없음 | `modules/push-office-native/android/src/main/java/expo/modules/pushoffice/QuickEntryActivity.kt:75,155–193,209–218`. 인식 텍스트는 일정 원문으로 저장될 수 있음: `133–135` |
| ML Kit GenAI prompt beta5 사용, 기기 내 추론 | `modules/push-office-native/android/build.gradle:18`, `modules/push-office-native/android/src/main/java/expo/modules/pushoffice/NanoClient.kt:12–24,26–50` |
| SDK 상태 확인의 자동 호출 | `app/(tabs)/index.tsx:28–40`, `app/(tabs)/settings.tsx:30–32` |
| 외부 항목 기본 꺼짐, 홈에서 직접 요청 | `src/store/slices/settingsSlice.ts:10`, `app/(tabs)/index.tsx:88–90` |
| 과거 외부 POST 전체 입력(현행 배포 여부 별도 확인): ownerId/ownerType/dateKey/timezone/types/city/stockTickers/newsKeywords/newsLanguage, 일정 내용 없음. PO-SEC-01 신규 경로는 선택된 types/city/stockTickers/newsLanguage만 전송하고 별도 인증 헤더 사용 | `src/features/digest/digestService.ts:11–22,42–49` |
| 외부 브리핑 결과도 로컬 저장 | `src/features/digest/digestWorkflow.ts:15–25`, `src/features/digest/digestService.ts:69–82` |
| 요청 IP 기반 메모리 제한, 도시·선택 유형 서버 로그 | `functions/src/index.ts:18–30,64–81` |
| 선택적 날씨/뉴스/주식 서버 호출, OpenAI 설정 시 외부 결과 요약 | `functions/src/services/briefing.service.ts:79–117`, `functions/src/utils/ai.ts:35–74,107–135` |
| 기본 시작은 로컬, Firebase 초기화 지연 | `src/features/auth/useAuthInit.ts:16–25`, `src/lib/firebase.ts:14–33` |
| 기존 Firebase 계정·설정·일정 읽기만 수행, 새 계정 없음 | `src/features/storage/legacyRecovery.ts:18–34`, `app/(auth)/sign-in.tsx:14–16`. 사용되지 않는 이전 `signInAnon` 함수의 존재와 UI 호출은 구별해야 함. |
| 이전 Firebase 원본/가져오기 원본 보존, 앱 삭제가 원격 삭제를 뜻하지 않음 | `README.md:30–34`, `src/features/storage/nativeStore.ts:9–18`, `app/(tabs)/settings.tsx:95–102` |
| Android 자동 백업 끔, 불필요한 카메라/저장소/오버레이 권한 차단 설정 | `app.json:23–29`. 최종 AAB manifest에서 결과 재확인 필요. |

## 패키지 내 네이티브 Firebase: 존재와 활성화 구분

초기 감사 시 존재하던 release APK를 `aapt2 dump resources`로 검사했을 때 `google_app_id`, `google_api_key`, `gcm_defaultSenderId`, `project_id`, `google_storage_bucket`, `firebase_database_url` 리소스가 모두 없었다. 저장소에 `google-services.json`과 Google services Gradle plugin 적용이 없고 앱·사용자 네이티브 모듈에서 수동 `FirebaseApp.initializeApp`/`FirebaseOptions` 호출도 발견하지 못했다. 설정값·키·환경 변수 값은 출력하지 않았다.

공식 Firebase API 문서는 application ID가 리소스에 없으면 `FirebaseOptions.fromResource()`가 null을 반환하고, 기본 `FirebaseApp.initializeApp(context)`는 리소스 설정이 없으면 null을 반환한다고 설명한다. 따라서 이 APK에서 `FirebaseInitProvider`, Messaging, Installations 컴포넌트의 manifest 존재만으로 네이티브 FCM/FIS 수집 활성화를 단정하지 않는다. 연결된 기기가 없어 이 감사에서 런타임 로그를 재확인하지는 못했다. **최종 1.1.0(코드 3) AAB에 설정이 추가되지 않았는지 재검증해야 한다.** JavaScript 기반 이전 계정 복구와 ML Kit 자체 진단 전송은 이 기본 네이티브 Firebase 초기화 여부와 별개다.

나중에 네이티브 FCM/FIS를 실제 설정하면 FCM 앱 버전/user-agent, FIS 설치 ID/user-agent 등의 공식 공개 범위를 다시 반영한다. 진단·공유 설정에 대한 추측으로 비활성화를 주장하지 않는다.

## 공식 자료

- [ML Kit Android 데이터 공개](https://developers.google.com/ml-kit/android-data-disclosure): `genai-prompt` 명시, 식별자·진단·설정 언어, HTTPS·제삼자 미전달. 최신 SDK 기준 문서이며 beta5만의 보관 기간을 확정하지 않음.
- [ML Kit 약관 및 개인정보](https://developers.google.com/ml-kit/terms): 실제 입력/출력은 기기 내 처리, 성능·사용 지표는 Google로 전송.
- [Firebase Android 데이터 공개](https://firebase.google.com/docs/android/play-data-disclosure): Messaging, Installations 및 사용별 인증/Firestore 공개 범위. Android SDK 자료를 JavaScript 복구 구현과 혼동하지 않음.
- [FirebaseOptions](https://firebase.google.com/docs/reference/android/com/google/firebase/FirebaseOptions) 및 [FirebaseApp](https://firebase.google.com/docs/reference/android/com/google/firebase/FirebaseApp): 기본 리소스 초기화 조건.
- [FCM 자동 초기화 제어](https://firebase.google.com/docs/cloud-messaging/android/get-started): 구성된 FCM의 자동 초기화 및 등록 동작.
- [Google Play 데이터 보안 양식](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en): SDK 전송도 수집에 포함, 로컬 전용 처리는 제외, 임시 처리·선택 여부·공유 예외 정의.
- [Android 데이터 유형 안내](https://developer.android.com/privacy-and-security/declare-data-use): 진단·기기 ID·입력 콘텐츠 등의 분류.

## 제출 전 미확정 사항

1. 원래 업로드 키 확보·인증서 대조와 최종 GitHub Actions 빌드 완료. 새 AAB는 아직 업로드하지 않았다.
2. 사용자 승인 후 IARC 약관 동의와 설문 제출을 완료했다. 대한민국 3+ 및 IARC 완료 상태를 확인했다. 앱 검토 전송·출시는 하지 않았다.
3. 최종 AAB의 manifest/네이티브 Firebase 리소스·외부 환경값 미주입과 선언의 일치 여부. 이전 대시보드 10/11 확인 후 마지막 콘텐츠 등급까지 완료되어 앱 설정 카드가 사라졌다. 기존 업로드 키 확보와 AAB 서명·업로드는 남아 있다.
4. 기존 활성 배포 버전 전체의 데이터 관행. 외부 백엔드·Firebase를 나중에 활성화하면 실제 URL·처리자 관계·서버/인프라 로그·이전 기록의 보관·삭제도 다시 확인해야 한다.

개인정보처리방침 공개 원본은 `docs/privacy/index.html`이고 `store-assets/privacy-policy-draft.ko.html`은 동일 내용의 **최종본** 복사본이다. 파일명만 이전 호환을 위해 유지한다. 초안 표시·미입력 연락처는 없으며, 공개 URL과 지원 이메일은 이미 저장·게시했다.

## PO-SEC-02 신규 암호화 백업 (2026-11-24)

일반 JSON 기존 호환은 유지되며, 별도 선택 시 Android 네이티브 PBKDF2-HMAC-SHA256/AES-256-GCM 기반 암호화 백업을 사용한다. 비밀번호는 영구 저장·외부 전송하지 않고 최근 성공한 수동 저장 시각/종류만 로컬에 기록한다. 외부 저장소 위치는 사용자가 직접 선택하며 기기 전체 DB 암호화·자동 업로드·Google Drive 동기화 기능을 뜻하지 않는다. 이전 배포의 JSON-only 처리와 새 코드 및 실제 릴리스 AAB는 구분하여 Play 신고를 다시 확인한다.
