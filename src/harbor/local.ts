export interface Features {
  remote?: string;
  channel?: string;
  laya?: boolean;
}

export async function local<T>(path: string, body: unknown = {}): Promise<T> {
  if (location.hostname !== '127.0.0.1') throw Error('Use npm start to open the local workspace.');
  const response = await fetch('/local/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'error',
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'Local request failed.');
  return result;
}
