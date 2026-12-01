import HomeIcon from '@mui/icons-material/Home';
import CardGiftcardIcon from '@mui/icons-material/CardGiftcard';
import VpnKeyIcon from '@mui/icons-material/VpnKey';
import PrivacyTipIcon from '@mui/icons-material/PrivacyTip';
import asyncComponentLoader from '@/utils/loader';

import { Pages, Routes } from './types';
import { Notifications } from '@mui/icons-material';
import GroupIcon from '@mui/icons-material/Group';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';

const routes: Routes = {
  [Pages.MyLists]: {
    component: asyncComponentLoader(() => import('@/pages/MyListsPage').then(m => ({ default: m.MyListsPage }))),
    path: '/mylists',
    title: 'Listes',
    icon: HomeIcon,
    inSideBar: false,
  },
  [Pages.Tribes]: {
    component: asyncComponentLoader(() => import('@/pages/TribesPage').then(m => ({ default: m.TribesPage }))),
    path: '/tribes',
    title: 'Tribus',
    icon: GroupIcon,
    inSideBar: false,
  },
  [Pages.Shopia]: {
    component: asyncComponentLoader(() => import('@/pages/ShopiaPage').then(m => ({ default: m.ShopiaPage }))),
    path: '/shopia',
    title: 'Shopia',
    icon: AutoAwesomeIcon,
    inSideBar: false,
  },
  [Pages.PrivacyPage]: {
    component: asyncComponentLoader(() => import('@/pages/PrivacyPage').then(m => ({ default: m.PrivacyPage }))),
    path: '/privacy',
    title: 'Confidentialité',
    icon: PrivacyTipIcon,
    inSideBar: true,
  },
  [Pages.CheckUpdates]: {
    component: asyncComponentLoader(() => import('@/pages/CheckUpdates').then(m => ({ default: m.CheckUpdates }))),
    path: '/checkupdates',
    title: 'Vérif. MAJ',
    icon: Notifications,
    inSideBar: true,
  },
  [Pages.Welcome]: {
    component: asyncComponentLoader(() => import('@/pages/Welcome')),
    path: '/',
    title: 'Welcome',
    icon: HomeIcon,
    inSideBar: false,
  },
  [Pages.LoginPage]: {
    component: asyncComponentLoader(() => import('@/pages/LoginPage')),
    path: '/login',
    title: 'Qui es-tu?',
    icon: VpnKeyIcon,
    inSideBar: false,
  },
  [Pages.ListContentsPage]: {
    component: asyncComponentLoader(() => import('@/pages/ListContentsPage')),
    path: '/listcontents',
    icon: CardGiftcardIcon,
    inSideBar: false,
  },
  [Pages.SharePage]: {
    component: asyncComponentLoader(() => import('@/pages/SharePage')),
    path: '/share',
    icon: CardGiftcardIcon,
    inSideBar: false,
  },
  [Pages.KeycloakCallback]: {
    component: asyncComponentLoader(() => import('@/pages/KeycloakCallback').then(m => ({ default: m.KeycloakCallback }))),
    path: '/auth/callback',
    inSideBar: false,
  },
  [Pages.KeycloakError]: {
    component: asyncComponentLoader(() => import('@/pages/KeycloakCallback').then(m => ({ default: m.KeycloakError }))),
    path: '/auth/error',
    inSideBar: false,
  },
  [Pages.ExternalRedirect]: {
    component: asyncComponentLoader(() => import('@/pages/ExternalRedirect').then(m => ({ default: m.ExternalRedirect }))),
    path: '/redirect',
    inSideBar: false,
  },
  [Pages.NotFound]: {
    component: asyncComponentLoader(() => import('@/pages/NotFound')),
    path: '*',
  },
};

export default routes;
