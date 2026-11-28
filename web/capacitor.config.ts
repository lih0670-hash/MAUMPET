import type { CapacitorConfig } from '@capacitor/cli'

const connected = process.env.MAUMPET_ANDROID_CONNECTED === '1'
const config: CapacitorConfig = {
  appId: connected ? 'app.maumpet.connected' : 'app.maumpet.demo',
  appName: connected ? '마음펫' : '마음펫 체험',
  webDir: 'dist-android',
  backgroundColor: '#fbf8f1',
  loggingBehavior: 'debug',
  android: { allowMixedContent: false, backgroundColor: '#fbf8f1' },
  // PC 개발 서버 URL을 지정하지 않는다. 앱에 웹 파일을 직접 포함한다.
}
export default config
