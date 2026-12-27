export function remoteEncoder(url, key, send = fetch) {
  const target = new URL(url);
  if (
    target.username ||
    target.password ||
    target.search ||
    target.hash ||
    (target.protocol !== 'https:' &&
      !(target.protocol === 'http:' && target.hostname === '127.0.0.1'))
  )
    throw Error('Use an HTTPS Laya endpoint or a loopback test server.');
  if (!key || key.trim().length < 32) throw Error('Set LAYA_API_KEY to the shared server secret.');
  target.pathname = target.pathname.replace(/\/$/, '') + '/v1/systemone/batch';
  return {
    remote: target.host,
    async score({ topic, texts }) {
      if (
        typeof topic !== 'string' ||
        !topic.trim() ||
        topic.length > 180 ||
        !Array.isArray(texts) ||
        !texts.length ||
        texts.length > 64 ||
        texts.some((t) => typeof t !== 'string' || t.length > 4000)
      )
        throw Error('Invalid topic or batch.');
      const response = await send(target, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(120000),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({
          model: 'english',
          states: texts,
          batch_size: 16,
          questions: {
            match: {
              type: 'choice',
              instructions: 'Does this message discuss the following topic? ' + topic,
              criteria: { yes: topic, no: 'Other topic' },
            },
          },
        }),
      });
      if (!response.ok)
        throw Error('Laya returned HTTP ' + response.status + '. Check the service and API key.');
      const { results } = await response.json();
      if (!Array.isArray(results) || results.length !== texts.length)
        throw Error('Incomplete Laya response.');
      return results.map((row) => {
        const value = row?.answers?.match?.probabilities?.yes;
        if (!Number.isFinite(value) || value < 0 || value > 1) throw Error('Invalid Laya score.');
        return value;
      });
    },
  };
}
