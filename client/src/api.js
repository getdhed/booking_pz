export async function sendJson(method, url, payload) {
  const response = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(payload === undefined ? {} : { 'Content-Type': 'application/json' })
    },
    body: payload === undefined ? undefined : JSON.stringify(payload)
  });

  if (response.status === 204) return null;
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null) {
    const error = new Error(body?.error?.message || 'Сервер не вернул данные.');
    error.status = response.status;
    error.code = body?.error?.code;
    error.details = body?.error?.details;
    throw error;
  }
  return body;
}

export function getJson(url) {
  return sendJson('GET', url);
}

export function postJson(url, payload) {
  return sendJson('POST', url, payload);
}
