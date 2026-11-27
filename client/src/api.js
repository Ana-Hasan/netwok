// In development use Vite's same-origin proxy. This avoids CORS/cookie issues
// when the client is opened as localhost, 127.0.0.1, or from a LAN address.
export const API_BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');
export async function api(path, options = {}) {
  const headers = { ...options.headers };
  if (!(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, { credentials: 'include', ...options, headers });
  } catch {
    throw new Error('Can’t reach the Netwok API. Start MongoDB and run npm run dev from the project folder.');
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 502 || response.status === 503) throw new Error('The Netwok API is unavailable. Check that MongoDB is running and restart the API server.');
  if (!response.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}
