import { execFile } from 'node:child_process';
import type { LcuCredentials } from './types';

export type CommandRunner = (command: string, args: readonly string[]) => Promise<string>;

export function parseClientCommandLine(commandLine: string): LcuCredentials | null {
  const port = /--app-port=(\d+)/.exec(commandLine)?.[1];
  const token = /--(?:remoting|remote)-auth-token=([^"\s]+)/.exec(commandLine)?.[1];
  if (port === undefined || token === undefined) return null;
  return { port: Number(port), token };
}

const defaultRunner: CommandRunner = (command, args) =>
  new Promise((resolve, reject) => {
    execFile(command, [...args], { windowsHide: true, timeout: 10_000 }, (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout);
    });
  });

const QUERY =
  'Get-CimInstance Win32_Process -Filter "Name=\'LeagueClientUx.exe\'" | Select-Object -ExpandProperty CommandLine';

/** Betiği base64 (UTF-16LE) verir; iç içe tırnak kaçışı sorunlarını ortadan kaldırır. */
export function buildPowerShellArgs(script: string): string[] {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded];
}

/**
 * `onDiagnostic` yalnızca bulunamama nedenini bildirir. Komut satırının kendisini (token içerir)
 * asla iletmez.
 */
export async function discoverCredentials(
  run: CommandRunner = defaultRunner,
  onDiagnostic: (message: string) => void = () => {},
): Promise<LcuCredentials | null> {
  let output: string;
  try {
    output = await run('powershell.exe', buildPowerShellArgs(QUERY));
  } catch (err) {
    onDiagnostic(
      `PowerShell sorgusu başarısız: ${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }
  const lines = output.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length === 0) {
    onDiagnostic('LeagueClientUx süreci için komut satırı çıktısı boş geldi.');
    return null;
  }
  for (const line of lines) {
    const creds = parseClientCommandLine(line);
    if (creds) return creds;
  }
  const names = [...new Set(lines.flatMap((l) => l.match(/--[\w-]+(?==)/g) ?? []))];
  onDiagnostic(
    `${lines.length} komut satırı bulundu ama hiçbirinde port ve token birlikte yok. ` +
      `Bayrak adları: ${names.join(' ') || '(yok)'}`,
  );
  return null;
}
