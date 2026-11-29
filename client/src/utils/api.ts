/**
 * Makes an authenticated API request: adds the `Authorization: Bearer <jwt>`
 * header and returns the response as is.
 *
 * There is no retry here: the session is renewed by the LoginContext (see
 * `refreshToken` in LoginContext.tsx) when the app starts and when the user comes
 * back to it. A 401/403 response here means the session is over.
 *
 * @param url The API endpoint URL
 * @param options Fetch options
 * @param jwt Current JWT token
 * @returns Fetch response
 */
export async function authenticatedFetch(
  url: string,
  options: RequestInit,
  jwt: string
): Promise<Response> {
  return fetch(url, {
    ...options,
    headers: {
      ...options.headers,
      Authorization: `Bearer ${jwt}`,
    },
  });
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

/**
 * Helper for making authenticated GET requests
 */
export async function authenticatedGet(url: string, jwt: string): Promise<Response> {
  return authenticatedFetch(url, { method: 'GET' }, jwt);
}

/**
 * Helper for making authenticated POST requests with a JSON body
 */
export async function authenticatedPost(
  url: string,
  body: unknown,
  jwt: string
): Promise<Response> {
  return authenticatedFetch(
    url,
    { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) },
    jwt
  );
}

/**
 * Helper for making authenticated PUT requests with a JSON body
 */
export async function authenticatedPut(
  url: string,
  body: unknown,
  jwt: string
): Promise<Response> {
  return authenticatedFetch(
    url,
    { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(body) },
    jwt
  );
}

/**
 * Helper for making authenticated PATCH requests with a JSON body
 */
export async function authenticatedPatch(
  url: string,
  body: unknown,
  jwt: string
): Promise<Response> {
  return authenticatedFetch(
    url,
    { method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify(body) },
    jwt
  );
}

/**
 * Helper for making authenticated DELETE requests
 */
export async function authenticatedDelete(url: string, jwt: string): Promise<Response> {
  return authenticatedFetch(url, { method: 'DELETE' }, jwt);
}
