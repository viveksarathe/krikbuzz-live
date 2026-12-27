export async function request(path, { token, body, signal } = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  let data;
  try {
    response = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST', headers, signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    data = await response.json();
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('Could not reach the match service. Please try again.');
  }
  if (response.status === 401 && token) {
    globalThis.window?.dispatchEvent(new CustomEvent('krikbuzz:session-expired', { detail: token }));
  }
  if (!response.ok) throw new Error(data.error?.message ?? 'Request failed. Please try again.');
  return data;
}
