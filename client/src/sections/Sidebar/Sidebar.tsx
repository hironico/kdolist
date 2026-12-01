import { Link } from 'react-router-dom';

import DefaultIcon from '@mui/icons-material/Deblur';
import InstallMobileIcon from '@mui/icons-material/InstallMobile';
import usePWAInstall from '@/components/PWAInstallPrompt/usePWAInstall';

import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import SwipeableDrawer from '@mui/material/SwipeableDrawer';
import Badge from '@mui/material/Badge';
import Divider from '@mui/material/Divider';
import Box from '@mui/material/Box';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';

import useTheme from '@/store/theme';
import { Themes } from '@/theme/types';

import routes from '@/routes';
import useSidebar from '@/store/sidebar';
import { useAuthenticatedApi } from '@/hooks/useAuthenticatedApi';
import { apiBaseUrl } from '@/config';
import { useEffect, useState } from 'react';

interface Tribe {
  id: string;
  name: string;
  adminId: string;
  groupMemberships?: Array<{
    status: string;
  }>;
}

function Sidebar() {
  const [isSidebarOpen, sidebarActions] = useSidebar();
  const [themeMode, themeActions] = useTheme();
  const { canInstall, requestInstallDialog } = usePWAInstall();
  const [pendingInvitationsCount, setPendingInvitationsCount] = useState(0);
  const api = useAuthenticatedApi();

  // Fetch tribes to check for pending invitations
  useEffect(() => {
    const fetchTribes = async () => {
      try {
        const response = await api.get(`${apiBaseUrl}/group`);
        if (response.ok) {
          const tribes: Tribe[] = await response.json();
          const invitedCount = tribes.filter(
            (tribe) => tribe.groupMemberships?.[0]?.status === 'INVITED'
          ).length;
          setPendingInvitationsCount(invitedCount);
        }
      } catch (error) {
        console.error('Failed to fetch tribes for badge', error);
      }
    };

    if (isSidebarOpen) {
      fetchTribes();
    }
  }, [api, isSidebarOpen]);

  const sidebarRoutes = Object.values(routes).filter((route) => route.inSideBar);

  return (
    <SwipeableDrawer
      anchor="left"
      open={isSidebarOpen}
      onClose={sidebarActions.close}
      onOpen={sidebarActions.open}
      disableBackdropTransition={false}
      swipeAreaWidth={30}
      // The invisible swipe-to-open strip is full height and sits above the
      // header (z-index drawer - 1). Start it below the header so it does not
      // swallow taps on the menu / back buttons.
      SwipeAreaProps={{ style: { top: 'var(--kdo-header-height)' } }}
      data-pw="sidebar"
      PaperProps={{
        sx: {
          width: 280,
          px: 1.5,
          pt: 'calc(12px + env(safe-area-inset-top))',
          '& .MuiList-root': { margin: 0 },
        },
      }}
    >
      <List disablePadding>
        {sidebarRoutes.map(({ path, title, icon: Icon }, index) => (
          <div key={path}>
            {index > 0 && <Divider />}
            <ListItem disablePadding>
              <ListItemButton component={Link} to={path as string} onClick={sidebarActions.close} sx={{ px: 1.5 }}>
                <ListItemIcon sx={{ minWidth: 36 }}>
                  {path === '/tribes' && pendingInvitationsCount > 0 ? (
                    <Badge badgeContent={pendingInvitationsCount} color="error">
                      {Icon ? <Icon /> : <DefaultIcon />}
                    </Badge>
                  ) : (
                    Icon ? <Icon /> : <DefaultIcon />
                  )}
                </ListItemIcon>
                <ListItemText primary={title} />
              </ListItemButton>
            </ListItem>
          </div>
        ))}

        {sidebarRoutes.length > 0 && <Divider />}

        {/* Install the app (hidden when already installed or not installable) */}
        {canInstall && (
          <>
            <ListItem disablePadding>
              <ListItemButton
                onClick={() => {
                  sidebarActions.close();
                  requestInstallDialog();
                }}
                sx={{ px: 1.5 }}
              >
                <ListItemIcon sx={{ minWidth: 36 }}><InstallMobileIcon /></ListItemIcon>
                <ListItemText primary="Installer l'application" />
              </ListItemButton>
            </ListItem>
            <Divider />
          </>
        )}

        {/* Appearance: follow the system, or force light / dark */}
        <ListItem disablePadding>
          <Box sx={{ px: 1.5, py: 1.5, width: '100%' }}>
            <ListItemText primary="Apparence" sx={{ mb: 1 }} />
            <ToggleButtonGroup
              exclusive
              fullWidth
              size="small"
              value={themeMode}
              onChange={(_e, value: Themes | null) => value && themeActions.setMode(value)}
              aria-label="apparence"
            >
              <ToggleButton value={Themes.SYSTEM} aria-label="automatique">Auto</ToggleButton>
              <ToggleButton value={Themes.LIGHT} aria-label="clair">Clair</ToggleButton>
              <ToggleButton value={Themes.DARK} aria-label="sombre">Sombre</ToggleButton>
            </ToggleButtonGroup>
          </Box>
        </ListItem>
        <Divider />

        {/* GitHub link */}
        <ListItem disablePadding>
          {/* A real link: opened by the browser on the tap (a redirect page gets its
              window.open blocked on mobile, the first tap did nothing). */}
          <ListItemButton
            component="a"
            href="https://github.com/hironico/kdolist"
            target="_blank"
            rel="noopener noreferrer"
            onClick={sidebarActions.close}
            sx={{ px: 1.5 }}
          >
            <ListItemIcon sx={{ minWidth: 36 }}><DefaultIcon /></ListItemIcon>
            <ListItemText primary="GitHub" />
          </ListItemButton>
        </ListItem>
      </List>
    </SwipeableDrawer>
  );
}

export default Sidebar;
