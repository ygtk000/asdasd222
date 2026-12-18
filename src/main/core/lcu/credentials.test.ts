import { describe, expect, it } from 'vitest';
import { buildPowerShellArgs, discoverCredentials, parseClientCommandLine } from './credentials';

const line =
  '"C:\\Riot Games\\League of Legends\\LeagueClientUx.exe" "--app-port=51234" "--remote-auth-token=ab_C-d12"';

describe('parseClientCommandLine', () => {
  it('tırnaklı argümanlardan okur', () => {
    expect(parseClientCommandLine(line)).toEqual({ port: 51234, token: 'ab_C-d12' });
  });
  it('ters sıra ve tırnaksız', () => {
    expect(parseClientCommandLine('x --remote-auth-token=ab_C-d12 --app-port=51234')).toEqual({
      port: 51234,
      token: 'ab_C-d12',
    });
  });
  it('istemcinin kullandığı --remoting-auth-token adını da okur', () => {
    expect(
      parseClientCommandLine(
        '"LeagueClientUx.exe" "--riotclient-auth-token=zzz" "--remoting-auth-token=ab_C-d12" "--app-port=51234"',
      ),
    ).toEqual({ port: 51234, token: 'ab_C-d12' });
  });
  it('riotclient token ve portunu karıştırmaz', () => {
    expect(
      parseClientCommandLine('"x" "--riotclient-auth-token=zzz" "--riotclient-app-port=1111"'),
    ).toBeNull();
  });
  it('token yoksa null', () => {
    expect(parseClientCommandLine('x --app-port=51234')).toBeNull();
  });
  it('port sayı değilse null', () => {
    expect(parseClientCommandLine('x --app-port=abc --remote-auth-token=t')).toBeNull();
  });
});

describe('discoverCredentials', () => {
  it('geçerli çıktıdan kimlik bilgisi döner', async () => {
    expect(await discoverCredentials(async () => line)).toEqual({ port: 51234, token: 'ab_C-d12' });
  });
  it('birden çok satırda ilk geçerliyi döner', async () => {
    expect(await discoverCredentials(async () => `junk\n${line}\n`)).toEqual({
      port: 51234,
      token: 'ab_C-d12',
    });
  });
  it('boş çıktıda null', async () => {
    expect(await discoverCredentials(async () => '')).toBeNull();
  });
  it('run hata fırlatırsa null', async () => {
    expect(
      await discoverCredentials(async () => {
        throw new Error('yok');
      }),
    ).toBeNull();
  });
});

describe('buildPowerShellArgs', () => {
  it('betiği tırnak sorunu olmadan -EncodedCommand ile verir', () => {
    const script = `Get-X -Filter "Name='a b'" | Select y`;
    const args = buildPowerShellArgs(script);
    expect(args).toContain('-EncodedCommand');
    const encoded = args[args.indexOf('-EncodedCommand') + 1] ?? '';
    expect(Buffer.from(encoded, 'base64').toString('utf16le')).toBe(script);
    expect(args).not.toContain('-Command');
  });
});

describe('discoverCredentials tanılama', () => {
  it('hata olursa nedenini bildirir ve null döner', async () => {
    const messages: string[] = [];
    const result = await discoverCredentials(
      async () => {
        throw new Error('spawn powershell.exe ENOENT');
      },
      (m) => messages.push(m),
    );
    expect(result).toBeNull();
    expect(messages.join('\n')).toContain('ENOENT');
  });
  it('boş çıktıyı bildirir', async () => {
    const messages: string[] = [];
    await discoverCredentials(
      async () => '',
      (m) => messages.push(m),
    );
    expect(messages.join('\n')).toContain('boş');
  });
  it('komut satırında port/token yoksa bildirir ama satırı yazmaz', async () => {
    const messages: string[] = [];
    const secretLine = '"x.exe" "--remote-auth-token=SECRET123"';
    await discoverCredentials(
      async () => secretLine,
      (m) => messages.push(m),
    );
    const text = messages.join('\n');
    expect(text).toContain('port');
    expect(text).not.toContain('SECRET123');
  });
  it('bulunamayınca bayrak adlarını (değerleri değil) listeler', async () => {
    const messages: string[] = [];
    await discoverCredentials(
      async () => '"x.exe" "--foo-bar=SECRET123" "--baz=1" --plain',
      (m) => messages.push(m),
    );
    const text = messages.join('\n');
    expect(text).toContain('--foo-bar');
    expect(text).toContain('--baz');
    expect(text).not.toContain('SECRET123');
  });
});
