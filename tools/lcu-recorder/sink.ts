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
  return {
    write(line) {
      if (closing === undefined) stream.write(`${JSON.stringify(line)}\n`);
    },
    close() {
      closing ??= new Promise<void>((resolve, reject) => {
        stream.once('error', reject);
        stream.end(resolve);
      });
      return closing;
    },
  };
}
