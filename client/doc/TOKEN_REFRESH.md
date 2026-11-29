# Session and JWT Renewal

This document explains how the user session is kept alive in the kdolist
application, so that the user does not have to log in again each time.

## Overview

- The server issues a JWT access token that is valid for **7 days**
  (`AUTH_TOKEN_EXPIRATION_TIME`, `7d` by default).
- The client keeps it in `localStorage` (`kdolist_auth`).
- Each time the user **comes back to the application**, the client exchanges the
  token for a new one that is valid for **7 days again**.

As long as the user comes back at least once every 7 days, they stay logged in.
After more than 7 days away the token has expired and the user logs in again.

There is **no refresh token**: the (still valid) access token is itself what
authorises the renewal.

## Architecture

### Server (`server/src/routes/api/auth.js`)

- **Endpoint**: `POST /api/v1/auth/refresh`
- **Authentication**: `Authorization: Bearer <current jwt>`. The token must still
  be valid. An expired or invalid token is rejected with `403`, a request without
  header with `401`.
- **Body**: none.
- **Response**: `{ "accessToken": "<new jwt>" }`. The user is reloaded from the
  database; if it does not exist anymore the answer is `401`.

The token contains the user profile (id, username, first name, last name,
email). It never contains the password.

### Client

#### Login context (`client/src/LoginContext.tsx`)

`refreshToken()` calls the endpoint above and stores the new token:

| Outcome | What happens |
|---------|--------------|
| Success | The new token replaces the old one (context + `localStorage`). |
| `401` / `403` | The token is cleared: the user is sent to the login page. |
| Network or server error | The token is **kept**, so being offline does not log the user out. |

If the user logs out while a renewal is in progress, the old session is not
restored.

The context calls `refreshToken()` automatically:

- when the application starts;
- each time the application comes back to the foreground (browser tab visible
  again, installed PWA reopened, window focused).

To avoid useless requests it is done **at most once per hour**
(`TOKEN_RENEW_MIN_INTERVAL_MS`): the token lasts 7 days, so renewing more often
brings nothing.

`checkToken()` (used by `ProtectedRoute` and the welcome page) verifies the token
with `GET /auth/whoami` and clears it if the server rejects it.

#### API helpers (`client/src/utils/api.ts`)

Low-level functions adding the `Authorization: Bearer <jwt>` header:

```typescript
import { authenticatedFetch, authenticatedPost } from '@/utils/api';

const response = await authenticatedFetch(url, { method: 'GET' }, jwt);
const response = await authenticatedPost(url, body, jwt);
```

They return the response as is and **do not retry**: a `401`/`403` means the
session is over.

#### Hook (`client/src/hooks/useAuthenticatedApi.ts`)

**Recommended way** to call the API from a component: the hook uses the current
token of the login context.

```typescript
import { useAuthenticatedApi } from '@/hooks/useAuthenticatedApi';

function MyComponent() {
  const api = useAuthenticatedApi();

  const lists = await api.get(`${apiBaseUrl}/giftlist/all`);
  const created = await api.post(`${apiBaseUrl}/gift`, giftData);
  const updated = await api.put(`${apiBaseUrl}/gift/123`, updateData);
  const patched = await api.patch(`${apiBaseUrl}/group/membership/1/status`, { status: 'ADMIN' });
  const removed = await api.delete(`${apiBaseUrl}/gift/123`);
}
```

All methods return a `Promise<Response>`.

## Token Storage

The login information is stored in `localStorage` under `kdolist_auth`:

```javascript
{
  "kdolist_auth": {
    "id": "user-id",
    "username": "john",
    "email": "john@example.com",
    "jwt": "eyJhbGci...",            // access token (7 days, renewed)
    "accessTokenProvider": "KEYCLOAK",
    "profile": { ... }
  }
}
```

On logout, `kdolist_auth` (and the `jwt` key written by the login callback) is
removed, and `POST /auth/logout` clears the server session.

## Configuration

`server/.env`:

```
AUTH_SECRET=...                  # JWT signing secret
AUTH_TOKEN_EXPIRATION_TIME=7d    # lifetime of a token (default: 7d)
```

The value of the running server is the one in its own `.env`: change it there and
restart the server. Tokens already issued keep their original lifetime.

## Testing

### Renewal

```javascript
// In the browser console: expiration of the current token (ms since epoch)
const { jwt } = JSON.parse(localStorage.getItem('kdolist_auth'));
JSON.parse(atob(jwt.split('.')[1])).exp * 1000;
```

Then reload the application (more than one hour after the previous renewal, or
open it in a fresh tab): the `exp` of the stored token moves 7 days ahead.

### Expired session

Set a short lifetime on a development server (`AUTH_TOKEN_EXPIRATION_TIME=1m`),
log in, wait for the token to expire and reload: the user is sent to the login
page.

## Troubleshooting

### The user is asked to log in again too often
**Cause**: the server still issues short-lived tokens.
**Check**: `AUTH_TOKEN_EXPIRATION_TIME` in the `.env` of the running server, and
that the server was restarted after the change.

### The user is logged out after a few days away
**Cause**: expected. The token is valid 7 days from the last renewal; after that
it has expired and cannot be renewed.

### The token is not renewed
**Check**: the renewal is skipped if it was done less than an hour ago. Look at
the `POST /auth/refresh` request in the network tab and at its status code.

## Security Considerations

1. **Tokens are stored in `localStorage`**
   - Acceptable for a PWA, protected by the same-origin policy
   - Cleared on logout

2. **A token can be renewed as long as it is valid**
   - A stolen token stays usable as long as it is renewed at least once every
     7 days
   - Logout clears the server session but does not invalidate a token that was
     already issued; this would require storing sessions on the server

3. **HTTPS required**
   - Always use HTTPS in production: the token travels in the `Authorization`
     header
