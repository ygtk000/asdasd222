export interface LcuCredentials {
  port: number;
  token: string;
}

export interface HttpResponse {
  status: number;
  body: unknown;
}

export interface LcuHttp {
  get(path: string): Promise<HttpResponse>;
  request(
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<HttpResponse>;
}

export interface LcuEvent {
  uri: string;
  eventType: 'Create' | 'Update' | 'Delete';
  data: unknown;
}

export interface LcuSocket {
  /** Dönen fonksiyon aboneliği bırakır. */
  onEvent(cb: (e: LcuEvent) => void): () => void;
  /** Kapanışta çağrılır; zaten kapalıysa hemen çağrılır. Dönen fonksiyon aboneliği bırakır. */
  onClose(cb: () => void): () => void;
  close(): void;
}
