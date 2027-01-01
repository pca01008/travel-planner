import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const helper = fileURLToPath(new URL('./trip-editor-credential.ps1', import.meta.url));
const failures = new Map([
  [11, '저장된 편집자 자격 증명이 없습니다. 일반 PowerShell에서 npm run trip:connect를 실행해 주세요.'],
  [12, '저장된 자격 증명을 이 Windows 계정에서 열 수 없습니다. 같은 PC와 계정을 사용하거나 npm run trip:connect로 다시 연결해 주세요.'],
  [13, '편집자 로그인이 거부되었거나 인증이 만료되었습니다. 웹 로그인을 확인한 뒤 npm run trip:connect를 실행해 주세요.'],
  [14, '이 계정에는 해당 여행의 편집 권한이 없습니다. 지정된 웹 편집자 계정을 확인해 주세요.'],
  [15, '편집자 인증 서버에 연결할 수 없습니다. Supabase 네트워크 접근 권한과 연결 상태를 확인해 주세요.'],
  [16, 'Windows 로컬 자격 증명 폴더에 접근할 수 없습니다. 일반 PowerShell의 계정과 폴더 권한을 확인해 주세요.'],
  [17, '편집자 연결은 일반 PowerShell 창에서 npm run trip:connect로 실행해 주세요.'],
  [18, '로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.'],
  [19, '추가 인증이 필요합니다. 관리자에게 문의해 주세요.'],
  [20, '이메일 인증을 완료한 후 다시 시도해 주세요.'],
  [21, '편집자 비밀번호를 확인한 후 npm run trip:connect로 다시 연결해 주세요.']
]);

export async function runEditorHelper(settings, mode, { platform = process.platform, launch = spawn } = {}) {
  if (platform !== 'win32') throw new Error('편집자 연결과 일정 저장은 자격 증명을 설정한 Windows PC에서 실행해 주세요.');
  if (!/^[^@\s]+@[^@\s]+$/.test(settings.editorEmail ?? '')) {
    throw new Error('trip-config.js에서 지정된 편집자 이메일을 확인해 주세요.');
  }
  const interactive = mode === 'Connect';
  const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const args = [
    '-NoLogo', '-NoProfile', ...(interactive ? [] : ['-NonInteractive']), '-File', helper,
    '-Mode', mode, '-TripId', settings.tripId, '-ProjectUrl', settings.origin,
    '-PublicKey', settings.publicKey, '-Email', settings.editorEmail
  ];
  const { code, output } = await new Promise((resolve, reject) => {
    const child = launch(powershell, args, {
      windowsHide: !interactive, stdio: interactive ? 'inherit' : ['ignore', 'pipe', 'ignore'],
      ...(interactive ? {} : { timeout: 35000 })
    });
    let chunks = '';
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', chunk => {
      chunks += chunk;
      if (chunks.length > 16384) {
        child.kill();
        reject(new Error('편집자 세션 응답이 올바르지 않습니다.'));
      }
    });
    child.once('error', () => reject(new Error(
      'Windows 자격 증명 도우미를 시작할 수 없습니다. 일반 PowerShell의 실행 권한을 확인해 주세요.'
    )));
    child.once('close', code => resolve({ code, output: chunks.trim() }));
  });
  if (code !== 0) throw new Error(failures.get(code) ??
    'Windows 자격 증명 도우미가 종료되었습니다. PowerShell 실행 정책과 네트워크 접근을 확인해 주세요.');
  if (!interactive && !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(output)) {
    throw new Error('편집자 세션을 확인할 수 없습니다. npm run trip:connect로 다시 연결해 주세요.');
  }
  return interactive ? undefined : output;
}
