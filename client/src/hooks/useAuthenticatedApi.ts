import { useContext, useCallback } from 'react';
import { LoginContext } from '@/LoginContext';
import {
  authenticatedGet,
  authenticatedPost,
  authenticatedPut,
  authenticatedPatch,
  authenticatedDelete,
} from '@/utils/api';

/**
 * Custom hook that provides API methods sending the current JWT.
 *
 * The session itself is renewed by the LoginContext (on start and when the user
 * comes back to the app), not by these methods.
 * @returns Object with authenticated API methods
 */
export function useAuthenticatedApi() {
  const { loginInfo } = useContext(LoginContext);
  const jwt = loginInfo.jwt || '';

  // Authenticated GET request
  const get = useCallback(
    async (url: string): Promise<Response> => authenticatedGet(url, jwt),
    [jwt]
  );

  // Authenticated POST request
  const post = useCallback(
    async (url: string, body: unknown): Promise<Response> => authenticatedPost(url, body, jwt),
    [jwt]
  );

  // Authenticated PUT request
  const put = useCallback(
    async (url: string, body: unknown): Promise<Response> => authenticatedPut(url, body, jwt),
    [jwt]
  );

  // Authenticated PATCH request
  const patch = useCallback(
    async (url: string, body: unknown): Promise<Response> => authenticatedPatch(url, body, jwt),
    [jwt]
  );

  // Authenticated DELETE request
  const del = useCallback(
    async (url: string): Promise<Response> => authenticatedDelete(url, jwt),
    [jwt]
  );

  return {
    get,
    post,
    put,
    patch,
    delete: del,
  };
}
