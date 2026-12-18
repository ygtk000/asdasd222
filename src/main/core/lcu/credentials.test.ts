import { describe, expect, it } from 'vitest';
import { discoverCredentials, parseClientCommandLine } from './credentials';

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
