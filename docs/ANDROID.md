# 안드로이드 마음펫 체험 앱

현재 웹을 Capacitor 8.6.2로 감싼 Android 프로젝트다. 3D 펫·성장·미션·상점·방 배치·가구 상호작용을 앱에 포함한다. 앱 ID는 `app.maumpet.demo`, 표시 이름은 `마음펫 체험`이다.

## 현재 범위

- 웹 파일을 APK 안에 포함한다. PC 개발 서버 URL이나 외부 공개 주소를 실행 주소로 사용하지 않는다.
- Supabase가 연결되기 전이므로 로컬 데모 모드다. 기록은 이 앱의 WebView 저장소에만 남고 PC 브라우저 기록과 공유되지 않는다. 앱 삭제/데이터 삭제 시 사라진다. 실제 내담자 공동 기록용 DB 연결은 별도다.
- 체험 APK는 디버그 서명이다. 이 PC의 기본 debug.keystore를 유지해야 다음 업데이트도 같은 서명으로 설치할 수 있다. Play 스토어 배포·운영 서명·실제 Auth 이메일 복귀/딥링크는 포함하지 않는다.
- Android 7.0(API 24) 이상을 대상으로 한다. 실제 휴대폰의 최신 Android System WebView와 GPU에서 3D를 확인해야 한다. 기기 검증 전에는 모든 기기 동작을 보장하지 않는다.

## 빌드

Java 21, Android SDK Platform 36, Build Tools 35.0.0(AGP 기본값), platform-tools를 준비한다. 이 PC에는 Build Tools 36.0.0도 설치했다. SDK 설치는 Google 이용약관을 확인하고 동의한 사용자가 진행한다. 이 프로젝트는 SDK 약관을 자동 수락하지 않는다.

```powershell
cd web
npm ci
npm run android:prepare
# JAVA_HOME, ANDROID_HOME이 있으면 이를 사용한다.
# 이 PC의 경우 LOCALAPPDATA/maumpet-android-tools 경로도 자동 검색한다.
npm run android:apk
```

성공하면 프로젝트 `android-output/maumpet-demo.apk`와 SHA-256 파일이 생성된다. `npm run android:open`은 Android Studio에서 프로젝트를 연다.

## 구성과 검증

- `capacitor.config.ts`: PC 서버 지정 없이 `dist-android`를 포함한다.
- `scripts/prepare-android.mjs`: 타입 검사, 명시적 데모 빌드, Android 생성/동기화. 일반 웹용 dist와 분리한다. 네이티브 번들에 서비스 워커가 없는지도 검사한다.
- `scripts/build-android.mjs`: Gradle assembleDebug/lintDebug 후 APK 복사와 해시 생성. Windows PowerShell 실행 정책을 바꾸지 않고 Node/Java로 실행한다. 빌드 도구를 몰래 설치하거나 라이선스를 수락하지 않는다.
- `MainActivity.java`: Android 상태 표시줄/하단 제스처 영역/키보드 공간과 웹 화면을 분리하고, 뒤로가기는 WebView의 화면 이력 또는 앱 최소화로 처리한다.
- 네이티브 아이콘/시작 화면을 마음펫 새싹으로 맞추고, 평문 HTTP 및 Android 백업을 끈다. 네이티브 브리지와 WebView 호스팅 때문에 INTERNET 권한은 유지한다.
- Capacitor의 네이티브 WebView·웹 파일 포함 기능 때문에 `@capacitor/core`, `@capacitor/android`, `@capacitor/cli`를 추가했다. 참고: https://capacitorjs.com/docs/android
- 멘토 피드백에 따라 Android의 기기 내 반복 알림을 위해 공식 `@capacitor/local-notifications@8.3.1`을 추가했다. 사용자가 알림 설정 버튼을 누를 때만 권한을 요청한다. `isExactNotification:false`로 예약하고 정확한 알람 권한은 병합 매니페스트에서 제거한다. 참고: https://capacitorjs.com/docs/apis/local-notifications

## 휴대폰 확인 항목

회원가입/온보딩 → 마음 체크 → 미션 적립 → 상점 구매/코인 차감 → 3D 방 이동/회전/착용/소파·독서·침대 동작 → 앱 종료/재실행 후 기록 유지 → 시스템 뒤로가기 → 키보드 입력 → 인터넷 없이 실행을 확인한다. 기기 설치·실행 결과와 APK 빌드 결과는 구분해 기록한다.

SDK 이용약관은 2026-11-16 이 대화에서 사용자가 직접 동의했다. SDK 명령행 도구 19.0과 Java 21은 이 PC의 LOCALAPPDATA/maumpet-android-tools 아래에 준비했다.

## 이번 빌드 결과 (2026-11-16)

- `assembleDebug`, `lintDebug` 통과. Android lint는 오류 0개이며 템플릿의 미사용 리소스·라이브러리 업데이트 등 경고 17개가 남아 있다.
- APK 4,510,873바이트, 앱 이름 `마음펫 체험`, 버전 `0.1.1-demo`, minSdk 24 / targetSdk 36을 aapt로 확인했다. APK v2 서명 검증을 통과했다.
- 웹 자산·3D 청크·10단계 그림·침대/캡모자 아이콘과 명시적인 데모 모드를 APK 내부에서 확인했다. 개발 서버 URL·서비스 워커·환경 파일·개인 서명키가 포함되지 않았는지도 검사했다.
- 웹 빌드, 데모 테스트 24개, Python 테스트 5개 통과. 실제 안드로이드 기기/에뮬레이터에서 설치·실행한 결과는 아직 없다.
- `android-output/`에 APK·SHA-256·설치안내·빌드 정보와 재빌드 가능한 소스 ZIP을 제공한다. 소스 ZIP에는 SDK/JDK·캐시·node_modules·개인 키·환경 파일을 넣지 않는다.

## Responsive update 0.1.1-demo

Phone layouts remain stacked. Tablet home and missions use two columns from 768px; room and inventory sit side by side from 1024px. 3D canvases resize with their container and have height limits, including short landscape screens. Verified browser viewports: 390x844, 768x1024, 1180x820. No physical Android rotation test performed. Demo invitation auto-fill is also included.

## 멘토 피드백 반영 0.1.2-demo (2026-11-18)

versionCode 3. 홈의 미완료 마음 체크 안내, 구체적인 글쓰기 질문과 저장 문구, 실제 3분 호흡, 미션 글 저장/열람, 읽기 쉬운 날짜별 마음 그래프, 실제 기록에 영향을 주지 않는 발표용 방 예시, 알림 설정/미리보기를 추가했다. 자세한 반영 범위는 `MENTOR-FEEDBACK-20261118.md`에 있다.

웹 브라우저의 음성 입력은 지원되는 환경에서만 동작한다. Android WebView에서는 키보드의 음성 입력을 안내한다. 앱은 음성 파일을 녹음/저장하지 않으며, APK에 마이크 권한을 추가하지 않았다. 실제 Android 로컬 알림 예약·수신·알림을 통한 앱 열기는 기기에서 확인해야 한다. 알림 설정은 PC 웹과 공유되지 않는다.

새 미션 글 RPC/칼럼은 migration으로 준비했으며 실제 DB에는 적용하지 않았다. 원문은 기존 본인 읽기 RLS를 따르고 상담사 리포트/AI 입력에는 포함하지 않는다. 기존 일일 5코인/주간 10코인·상품 30코인을 유지한다. 일반 웹 빌드/데모 테스트 26개/SQL 테스트 10개/Python 테스트 5개 및 Android assembleDebug/lintDebug를 확인한다.

2026-11-18 검증 완료: 390x844/1180x820 브라우저 화면, 실제 180초 호흡과 일시정지/재개, 5코인 한 번 적립, 감사 글 저장/재로딩, 체크 완료 후 홈 안내 숨김, 알림 미리보기, 그래프 점 선택/날짜별 표, 예시 방의 실제 방 보존을 확인했다. APK v2 서명과 versionCode 3을 검증했다. Android lint는 오류 0개/경고 17개이며 실제 기기 알림 수신과 STT는 미검증이다.
