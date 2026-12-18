import { createWriteStream } from 'node:fs';

export interface RecordLine {
  t: number;
  kind: 'snapshot' | 'event';
  uri: string;
  eventType?: string;
  status?: number;
  error?: string;
  data?: unknown;
}

export interface RecordSink {
  write(line: RecordLine): void;
  close(): Promise<void>;
}

export function createJsonlSink(filePath: string): RecordSink {
  const stream = createWriteStream(filePath, { flags: 'a', encoding: 'utf8' });
  let closing: Promise<void> | undefined;
  let failure: Error | undefined;
  let rejectClosing: ((err: Error) => void) | undefined;
  // Dinleyici baştan takılı: kapanıştan önce gelen akış hatası da yakalanır.
  stream.on('error', (err: Error) => {
    failure ??= err;
    rejectClosing?.(failure);
  });
  return {
    write(line) {
      if (closing === undefined && failure === undefined) stream.write(`${JSON.stringify(line)}\n`);
    },
    close() {
      closing ??= new Promise<void>((resolve, reject) => {
        if (failure !== undefined) {
          reject(failure);
          return;
        }
        rejectClosing = reject;
        stream.end(resolve);
      });
      return closing;
    },
  };
}
