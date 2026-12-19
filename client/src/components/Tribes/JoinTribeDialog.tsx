import React, { useState, useEffect, useRef } from 'react';
import { TextField, CircularProgress, Typography, Box, List, Button, IconButton, useMediaQuery, useTheme } from '@mui/material';
import BottomDialog from '@/components/BottomDialog/BottomDialog';
import SwipeableListItem from '@/components/SwipeableListItem/SwipeableListItem';
import { Group as GroupIcon, Login as LoginIcon } from '@mui/icons-material';
import { useAuthenticatedApi } from '@/hooks/useAuthenticatedApi';
import { apiBaseUrl } from '@/config';
import useNotifications from '@/store/notifications';
import { nestedListSx } from '../styled';

interface JoinTribeDialogProps {
    open: boolean;
    onClose: () => void;
    onJoinRequested?: () => void;
    /** IDs of tribes the user already has a membership with (any status). */
    knownTribeIds?: string[];
}

interface SearchGroup {
    id: string;
    name: string;
    adminId: string;
    admin?: {
        id: string;
        username: string;
        firstname: string | null;
        lastname: string | null;
    };
    groupMemberships?: { id: string }[];
}

const JoinTribeDialog: React.FC<JoinTribeDialogProps> = ({
    open,
    onClose,
    onJoinRequested,
    knownTribeIds = [],
}) => {
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState<SearchGroup[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [submittingTribeId, setSubmittingTribeId] = useState<string | null>(null);
    const api = useAuthenticatedApi();
    const [, notificationsActions] = useNotifications();
    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const theme = useTheme();
    const isMobile = useMediaQuery(theme.breakpoints.down('sm'));

    // Reset state when dialog closes
    useEffect(() => {
        if (!open) {
            setSearchQuery('');
            setSearchResults([]);
            setSubmittingTribeId(null);
        }
    }, [open]);

    // Debounced search
    useEffect(() => {
        if (debounceRef.current) {
            clearTimeout(debounceRef.current);
        }

        const query = searchQuery.trim();
        if (query.length < 2) {
            setSearchResults([]);
            return;
        }

        debounceRef.current = setTimeout(() => {
            performSearch(query);
        }, 300);

        return () => {
            if (debounceRef.current) {
                clearTimeout(debounceRef.current);
            }
        };
    }, [searchQuery]);

    const performSearch = async (query: string) => {
        setIsSearching(true);
        try {
            const response = await api.get(`${apiBaseUrl}/group/search?query=${encodeURIComponent(query)}`);
            if (response.ok) {
                const data = await response.json();
                // Exclude tribes the user already has a membership with
                setSearchResults(data.filter((tribe: SearchGroup) => !knownTribeIds.includes(tribe.id)));
            }
        } catch (error) {
            console.error('Failed to search tribes', error);
            notificationsActions.push({
                options: { variant: 'error' },
                message: 'Impossible de rechercher des tribus !'
            });
        } finally {
            setIsSearching(false);
        }
    };

    const handleJoinRequest = async (tribe: SearchGroup) => {
        setSubmittingTribeId(tribe.id);
        try {
            const response = await api.post(`${apiBaseUrl}/group/${tribe.id}/join`, {});
            if (response.ok) {
                notificationsActions.push({
                    options: { variant: 'success' },
                    message: `Demande envoyée pour rejoindre « ${tribe.name} » ! Les administrateurs ont été notifiés.`
                });
                // Remove the joined tribe from search results
                setSearchResults(prev => prev.filter(t => t.id !== tribe.id));
                if (onJoinRequested) {
                    onJoinRequested();
                }
            } else {
                const errorText = await response.text();
                console.error(`Cannot request to join tribe: ${errorText}`);
                notificationsActions.push({
                    options: { variant: 'error' },
                    message: `Impossible d'envoyer la demande pour « ${tribe.name} ».`
                });
            }
        } catch (error) {
            console.error('Failed to request joining tribe', error);
            notificationsActions.push({
                options: { variant: 'error' },
                message: 'Erreur lors de l\'envoi de la demande.'
            });
        } finally {
            setSubmittingTribeId(null);
        }
    };

    const formatAdminName = (admin: SearchGroup['admin']): string => {
        if (!admin) return 'Inconnu';
        const fullName = [admin.firstname, admin.lastname].filter(Boolean).join(' ');
        return fullName || admin.username;
    };

    return (
        <BottomDialog
            open={open}
            handleClose={onClose}
            title="Rejoindre une tribu"
            scrollable
            contents={
                <Box sx={{ px: 2 }}>
                    <Typography variant="caption" gutterBottom sx={{ display: 'block', mb: 2 }}>
                        Recherchez une tribu par son nom, puis cliquez sur « Rejoindre » pour envoyer une demande. Les administrateurs de la tribu seront notifiés.
                    </Typography>
                    <TextField
                        fullWidth
                        autoFocus
                        label="Rechercher une tribu"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Saisissez le nom d'une tribu…"
                        InputProps={{
                            endAdornment: isSearching ? <CircularProgress color="inherit" size={20} /> : null,
                        }}
                        sx={{ mb: 2 }}
                    />

                    {/* Search Results */}
                    {searchResults.length > 0 && (
                        <List sx={{ ...nestedListSx, m: 0 }}>
                            {searchResults.map((tribe) => {
                                const memberCount = tribe.groupMemberships?.length ?? 0;
                                return (
                                    <SwipeableListItem
                                        key={`search-${tribe.id}`}
                                        keyId={`search-tribe-${tribe.id}`}
                                        primaryText={
                                            <Typography variant="body1" noWrap fontWeight={500}>
                                                {tribe.name}
                                            </Typography>
                                        }
                                        secondaryText={
                                            isMobile ? (
                                                <Box component="span">
                                                    <Typography variant="caption" color="text.secondary" noWrap component="span" sx={{ display: 'block' }}>
                                                        Admin : {formatAdminName(tribe.admin)}
                                                    </Typography>
                                                    <Typography variant="caption" color="text.secondary" noWrap component="span" sx={{ display: 'block' }}>
                                                        {memberCount} membre{memberCount > 1 ? 's' : ''}
                                                    </Typography>
                                                </Box>
                                            ) : (
                                                <Typography variant="caption" color="text.secondary" noWrap component="span">
                                                    Admin : {formatAdminName(tribe.admin)} · {memberCount} membre{memberCount > 1 ? 's' : ''}
                                                </Typography>
                                            )
                                        }
                                        icon={<GroupIcon />}
                                        iconTint="primary.main"
                                        rightContent={
                                            isMobile ? (
                                                <IconButton
                                                    size="small"
                                                    color="primary"
                                                    disabled={submittingTribeId === tribe.id}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        handleJoinRequest(tribe);
                                                    }}
                                                    aria-label="Rejoindre"
                                                    sx={{
                                                        bgcolor: 'primary.main',
                                                        color: '#ffffff',
                                                        '&:hover': { bgcolor: 'primary.dark' },
                                                        width: 36,
                                                        height: 36,
                                                    }}
                                                >
                                                    {submittingTribeId === tribe.id
                                                        ? <CircularProgress size={18} sx={{ color: '#ffffff' }} />
                                                        : <LoginIcon fontSize="small" />}
                                                </IconButton>
                                            ) : (
                                                <Button
                                                    variant="contained"
                                                    size="small"
                                                    color="primary"
                                                    startIcon={submittingTribeId === tribe.id
                                                        ? <CircularProgress size={14} sx={{ color: '#ffffff' }} />
                                                        : <LoginIcon />
                                                    }
                                                    disabled={submittingTribeId === tribe.id}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        handleJoinRequest(tribe);
                                                    }}
                                                >
                                                    Rejoindre
                                                </Button>
                                            )
                                        }
                                    />
                                );
                            })}
                        </List>
                    )}

                    {/* Empty States */}
                    {!isSearching && searchQuery.trim().length >= 2 && searchResults.length === 0 && (
                        <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', py: 3 }}>
                            Aucune tribu trouvée pour « {searchQuery.trim()} ».
                        </Typography>
                    )}
                    {searchQuery.trim().length < 2 && !isSearching && (
                        <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', py: 3 }}>
                            Saisissez au moins 2 caractères pour commencer la recherche.
                        </Typography>
                    )}
                </Box>
            }
        />
    );
};

export default JoinTribeDialog;
