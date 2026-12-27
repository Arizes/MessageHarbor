export interface Features {
  remote?: string;
  channel?: string;
  laya?: boolean;
}

export const extension = location.protocol === 'chrome-extension:';
export async function local<T>(path: string, body: unknown = {}): Promise<T> {
  if (!extension && location.hostname !== '127.0.0.1')
    throw Error('Use npm start to open the local workspace.');
  const response = await fetch((extension ? 'http://127.0.0.1:4174' : '') + '/local/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'error',
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'Local request failed.');
  return result;
}
