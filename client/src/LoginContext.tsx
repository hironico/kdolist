import { createContext, FC, PropsWithChildren, useCallback, useEffect, useRef, useState } from 'react';
import { apiBaseUrl } from './config';

// The token lasts 7 days on the server. Each time the user comes back to the
// application it is renewed for another 7 days, but no more than once per hour
// (renewing on every return would only add requests).
const TOKEN_RENEW_MIN_INTERVAL_MS = 60 * 60 * 1000;

export interface LoginProfile {
  id: string;
  username: string;
  firstname: string;
  lastname: string;
}

export interface LoginInfoProps {
  id: string | undefined;
  username: string | undefined;
  firstname?: string;
  lastname?: string;
  password?: string;
  email: string | undefined;
  accessToken?: string;
  accessTokenProvider?: string;
  jwt?: string;
  profile?: LoginProfile | null;
}

export interface GiftListAccess {
  groupId: string;
}

export interface GiftList {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
  ownerId: string;
  owner?: LoginInfoProps;
  showTakenToOwner?: boolean;
  isCollaborative?: boolean;
  groupAccesses?: GiftListAccess[];
}

export interface Gift {
  id: string;
  name: string;
  description?: string;
  isHidden?: boolean;
  isFavorite?: boolean;
  rank: number;
  selectedAt?: Date | null;
  selectedById?: string | null;
  /**
   * Public identity of the user who reserved the gift (never the email).
   * Not sent to the list owner unless the list shows taken gifts to the owner.
   */
  selectedBy?: {
    id: string;
    firstname?: string | null;
    lastname?: string | null;
    username: string;
  } | null;
  createdAt: Date;
  updatedAt: Date;
  giftListId?: string;

  links: GiftLink[];
  images: GiftImage[];
}

export interface GiftLink {
  id: string;
  url: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
  giftId: string;
}

export interface GiftImage {
  id?: string;
  url: string;
  createdAt: Date;
  updatedAt: Date;
  giftId: string;
}

export interface AppContext {
  loginInfo: LoginInfoProps;
  setLoginInfo: (info: LoginInfoProps) => void;
  checkToken: () => Promise<boolean>;
  refreshToken: () => Promise<boolean>;

  giftList: GiftList | null;
  setGiftList: (list: GiftList | null) => void;

  giftListContents: Gift[];
  setGiftListContents: (contents: Gift[]) => void;

  // PWA update status
  updateAvailable: boolean;
  setUpdateAvailable: (available: boolean) => void;
}

const defaultLoginInfo: LoginInfoProps = {
  username: '',
  email: '',
  accessToken: '',
  accessTokenProvider: '',
  id: '',
  jwt: '',
};

const defaultListInfo: GiftList = {
  id: '-1',
  name: '',
  createdAt: new Date(),
  updatedAt: new Date(),
  ownerId: '',
};
const defaultListContent: Gift[] = [];

const defaultAppContext: AppContext = {
  loginInfo: defaultLoginInfo,
  setLoginInfo: (_loginInfo: LoginInfoProps) => {},
  checkToken: () => {
    return new Promise<boolean>((accept) => {
      accept(false);
    });
  },
  refreshToken: () => {
    return new Promise<boolean>((accept) => {
      accept(false);
    });
  },

  giftList: defaultListInfo,
  setGiftList: (_list: GiftList | null) => {},

  giftListContents: defaultListContent,
  setGiftListContents: (_contents: Gift[]) => {},

  updateAvailable: false,
  setUpdateAvailable: (_available: boolean) => {},
};

export const LoginContext = createContext<AppContext>(defaultAppContext);

export const LoginContextProvider: FC<PropsWithChildren> = (props) => {
  // Initialize login info from localStorage if available
  const [loginInfo, setLoginInfoState] = useState<AppContext['loginInfo']>(() => {
    try {
      const stored = localStorage.getItem('kdolist_auth');
      if (stored) {
        const parsed = JSON.parse(stored);
        return { ...defaultLoginInfo, ...parsed };
      }
    } catch (error) {
      console.error('Error loading stored auth:', error);
    }
    return defaultLoginInfo;
  });

  const [giftList, setGiftList] = useState<AppContext['giftList']>(defaultListInfo);
  const [giftListContents, setGiftListContents] = useState<AppContext['giftListContents']>([]);
  const [updateAvailable, setUpdateAvailable] = useState(false);

  // Always the latest login info, for async code (token renewal) that would
  // otherwise work with a stale copy and overwrite a newer state.
  const loginInfoRef = useRef(loginInfo);
  loginInfoRef.current = loginInfo;

  // Wrapper to persist login info to localStorage
  const setLoginInfo = (info: LoginInfoProps) => {
    loginInfoRef.current = info;
    setLoginInfoState(info);
    
    // Persist to localStorage
    try {
      if (info.jwt) {
        localStorage.setItem('kdolist_auth', JSON.stringify(info));
      } else {
        // Clear auth if JWT is empty
        localStorage.removeItem('kdolist_auth');
      }
    } catch (error) {
      console.error('Error saving auth to localStorage:', error);
    }
  };

  const checkToken = async () => {
    if (!loginInfo.jwt) {
      return false;
    }

    const response = await fetch(`${apiBaseUrl}/auth/whoami`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${loginInfo.jwt}`,
      },
    });

    if (!response.ok) {
      // Clear invalid token
      setLoginInfo({ ...loginInfo, jwt: '' });
    }

    return response.ok;
  };

  /**
   * Renews the session: exchanges the current (still valid) token for a new one
   * that is valid for a full period again.
   *
   * - success: the new token is stored.
   * - 401/403 (token expired or user gone): the token is cleared, the user has
   *   to log in again.
   * - network or server error: the token is kept, so being offline does not log
   *   the user out.
   */
  const refreshToken = async () => {
    const sentJwt = loginInfoRef.current.jwt;
    if (!sentJwt) {
      return false;
    }

    try {
      const response = await fetch(`${apiBaseUrl}/auth/refresh`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sentJwt}`,
        },
      });

      // The user logged out (or logged in again) while waiting: do not resurrect the old session.
      if (loginInfoRef.current.jwt !== sentJwt) {
        return false;
      }

      if (response.ok) {
        const data = await response.json();
        setLoginInfo({ ...loginInfoRef.current, jwt: data.accessToken });
        return true;
      }

      console.error('Token refresh failed:', response.status);
      if (response.status === 401 || response.status === 403) {
        setLoginInfo({ ...loginInfoRef.current, jwt: '', accessToken: '' });
      }
      return false;
    } catch (error) {
      console.error('Error refreshing token:', error);
      return false;
    }
  };

  // Renew the token when the app starts and each time the user comes back to it
  // (tab or installed PWA back in the foreground), at most once per hour.
  const lastRenewRef = useRef(0);
  const renewingRef = useRef(false);
  const refreshTokenRef = useRef(refreshToken);
  refreshTokenRef.current = refreshToken;

  const renewSessionIfDue = useCallback(async () => {
    if (!loginInfoRef.current.jwt || renewingRef.current) return;
    if (Date.now() - lastRenewRef.current < TOKEN_RENEW_MIN_INTERVAL_MS) return;

    renewingRef.current = true;
    try {
      if (await refreshTokenRef.current()) {
        lastRenewRef.current = Date.now();
      }
    } finally {
      renewingRef.current = false;
    }
  }, []);

  useEffect(() => {
    renewSessionIfDue();

    const onBackToApp = () => {
      if (document.visibilityState === 'visible') {
        renewSessionIfDue();
      }
    };
    document.addEventListener('visibilitychange', onBackToApp);
    window.addEventListener('focus', onBackToApp);
    return () => {
      document.removeEventListener('visibilitychange', onBackToApp);
      window.removeEventListener('focus', onBackToApp);
    };
  }, [renewSessionIfDue]);

  return (
    <LoginContext.Provider
      value={{
        loginInfo,
        setLoginInfo,
        checkToken,
        refreshToken,
        giftList,
        setGiftList,
        giftListContents,
        setGiftListContents,
        updateAvailable,
        setUpdateAvailable,
      }}
    >
      {props.children}
    </LoginContext.Provider>
  );
};
