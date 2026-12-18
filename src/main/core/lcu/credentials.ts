import { execFile } from 'node:child_process';
import type { LcuCredentials } from './types';

export type CommandRunner = (command: string, args: readonly string[]) => Promise<string>;

export function parseClientCommandLine(commandLine: string): LcuCredentials | null {
  const port = /--app-port=(\d+)/.exec(commandLine)?.[1];
  const token = /--remote-auth-token=([^"\s]+)/.exec(commandLine)?.[1];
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

export async function discoverCredentials(
  run: CommandRunner = defaultRunner,
): Promise<LcuCredentials | null> {
  try {
    const output = await run('powershell.exe', ['-NoProfile', '-Command', QUERY]);
    for (const line of output.split(/\r?\n/)) {
      const creds = parseClientCommandLine(line);
      if (creds) return creds;
    }
    return null;
  } catch {
    return null;
  }
}
