import { Box, Grid, List } from '@mui/material';
import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { SegmentedControl } from '@ios27_design_system/react';

import { Gift, LoginContext } from '@/LoginContext';
import { apiBaseUrl } from '@/config';
import useNotifications from '@/store/notifications';
import ConfirmAlert from '../ConfirmAlert';
import GiftForm from './GiftForm';
import AddActionSection from '../AddActionSection';
import { nestedListSx } from '../styled';
import { EmptyStateCard, FacebookLikeCircularProgress } from '../EmptyStateCard';
import { usePageActions, FLOATING_ACTION_PILL_CLEARANCE } from '@/sections/FloatingActionPill';
import { useNavigate } from 'react-router-dom';
import GiftsListItem from './GiftsListItem';
import GiftGridItem from './GiftGridItem';
import { FilterBar } from '../FilterBar';
import { Filter } from '../FilterBar/FilterBar';
import { useAuthenticatedApi } from '@/hooks/useAuthenticatedApi';
import {
  closestCenter,
  CollisionDetection,
  DndContext,
  DragEndEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import {
  sortableKeyboardCoordinates,
  SortableContext,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { giftCategory, reorderGifts, sortGifts } from './giftOrdering';

// List / grid display, shown as an iOS segmented control.
type ViewMode = 'list' | 'grid';
const VIEW_MODES: ViewMode[] = ['list', 'grid'];
const VIEW_MODE_LABELS = ['Liste', 'Grille'];

// Gifts taken for longer than this are proposed for deletion to the list owner.
const OLD_TAKEN_MONTHS = 6;
const CLEANUP_SNOOZE_KEY_PREFIX = 'kdolist_gift_cleanup_snoozed_until_';
const CLEANUP_SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;

const oldTakenCutoff = (): number => {
  const d = new Date();
  d.setMonth(d.getMonth() - OLD_TAKEN_MONTHS);
  return d.getTime();
};

const newEmptyGift = (): Gift => {
  return {
    id: '',
    name: '',
    description: '',
    createdAt: new Date(),
    updatedAt: new Date(),
    links: [],
    images: [],
    rank: 0,
    selectedAt: null,
    selectedById: null,
  };
};

type GiftsListProps = {
  editable: boolean;
};

const GifsList: React.FC<GiftsListProps> = ({ editable }) => {
  const appContext = useContext(LoginContext);
  const navigate = useNavigate();
  const [, notificationsActions] = useNotifications();
  const [gift, setGift] = useState<Gift>(newEmptyGift());
  const [giftEditorOpen, setGiftEditorOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeFilters, setActiveFilters] = useState<Filter<Gift>[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [savingRanks, setSavingRanks] = useState(false);
  const cleanupProposedRef = useRef(false);
  const listViewRef = useRef<HTMLDivElement>(null);
  const gridViewRef = useRef<HTMLDivElement>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    // Load view mode from localStorage, default to 'list' if not found
    const savedViewMode = localStorage.getItem('kdolist_gift_view_mode');
    return (savedViewMode === 'list' || savedViewMode === 'grid') ? savedViewMode : 'list';
  });

  const api = useAuthenticatedApi();
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 1000, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleViewModeChange = (newViewMode: ViewMode | undefined) => {
    if (newViewMode) {
      setViewMode(newViewMode);
      // Save preference to localStorage
      localStorage.setItem('kdolist_gift_view_mode', newViewMode);
    }
  };

  const showError = useCallback((message: string) => {
    notificationsActions.push({
      options: {
        variant: 'error',
      },
      message: message,
    });
  }, []);

  const fetchListContents = () => {
    try {
      if (!appContext.giftList) {
        console.log('Cannot fetch list contents since no list is defined in the context.');
        return;
      }

      appContext.setGiftListContents([]);
      setLoading(true);

      const url = `${apiBaseUrl}/giftlist/contents/${appContext.giftList.id}`;

      api.get(url)
        .then((response) => {
          if (response.ok) {
            response.json().then((data) => {
              appContext.setGiftListContents(data);
            }).finally(() => setLoading(false));
          } else {
            showError('Impossible de récupérer le contenu de la liste.');
            console.error('Failed to fetch details', JSON.stringify(response, null, 2));
            navigate('/login');
            setLoading(false);
          }
        });
    } catch (error) {
      showError(`Erreur technique: ${error}`);
      console.error('Error fetching details:', error);
      setLoading(false);
    }

    // do not use finally block here because of threading issue
    // the json transform of response is async and finally block will 
    // execute before json promise is finished leading to display inconsistencies
  };

  useEffect(() => {
    setLoading(true);
    appContext.setGiftListContents([]);
    fetchListContents();
    setGift(newEmptyGift());
  }, []);

  const deleteGift = () => {
    api.delete(`${apiBaseUrl}/gift/${gift.id}`)
      .then((response) => {
        if (!response.ok) {
          console.error(JSON.stringify(response));
          showError(`Impossible de supprimer l'entrée dans la liste.`);
        } else {
          fetchListContents();
          setGift(newEmptyGift);
        }
      }).catch(error => {
        console.error(`Cannot delete gift item from the list: ${error}`);
        showError(`Impossible de supprimer l'entrée dans la liste.`);
      }).finally(() => {
        setConfirmDeleteOpen(false);
      });
  };

  const handleDeleteGift = () => {
    deleteGift();
    setConfirmDeleteOpen(false);
  };

  const handleConfirmDeleteGift = (gift: Gift) => {
    setGift(gift);
    setConfirmDeleteOpen(true);
  }

  const toggleSelectGift = (gift: Gift) => {
    const isTaken = gift.selectedById !== null;
    const isTakenByCurrentUser = gift.selectedById === appContext.loginInfo.id;
    
    // If gift is taken by someone else, don't allow untaking
    if (isTaken && !isTakenByCurrentUser) {
      showError(`Ce cadeau a été réservé par quelqu'un d'autre. Vous ne pouvez pas le libérer.`);
      return;
    }
    
    const url = isTaken ? `${apiBaseUrl}/gift/untake/${gift.id}` : `${apiBaseUrl}/gift/take/${gift.id}`;

    api.post(url, {}).then((response) => {
      if (!response.ok) {
        response.text().then(errorMsg => {
          console.error(errorMsg);
          showError(errorMsg || `Impossible de marquer ce cadeau comme étant offert/réservé.`);
        });
      } else {
        fetchListContents();
        setGift(newEmptyGift);
      }
    });
  };

  const toggleFavorite = (gift: Gift) => {
    api.post(`${apiBaseUrl}/gift/favorite/${gift.id}`, {}).then((response) => {
      if (!response.ok) {
        console.error(JSON.stringify(response));
        showError(`Impossible de marquer ce cadeau comme favori.`);
      } else {
        // Update local state instead of reloading entire list
        const updatedContents = appContext.giftListContents.map(g =>
          g.id === gift.id ? { ...g, isFavorite: !g.isFavorite } : g
        );
        appContext.setGiftListContents(updatedContents);
      }
    });
  };

  const handleDragEnd = async ({ active, over }: DragEndEvent) => {
    if (!over || !appContext.giftList || savingRanks) return;

    const previousContents = appContext.giftListContents;
    const reorderedGifts = reorderGifts(previousContents, String(active.id), String(over.id));
    if (!reorderedGifts) return;

    appContext.setGiftListContents(reorderedGifts);
    setSavingRanks(true);

    try {
      const response = await api.put(`${apiBaseUrl}/giftlist/${appContext.giftList.id}/gifts/ranks`, {
        giftIds: reorderedGifts.map(gift => gift.id),
      });
      if (!response.ok) throw new Error(await response.text());
    } catch (error) {
      console.error('Cannot save gift ranks:', error);
      appContext.setGiftListContents(previousContents);
      showError(`Impossible d'enregistrer le nouvel ordre des cadeaux.`);
    } finally {
      setSavingRanks(false);
    }
  };

  const handleAddGift = () => {
    setGift(newEmptyGift());
    setGiftEditorOpen(true);
  };

  const handleEditGift = (giftToEdit: Gift) => {
    setGift({ ...giftToEdit });
    setGiftEditorOpen(true);
  };

  const handleCloseGiftForm = (refresh: boolean) => {
    setGiftEditorOpen(false);

    if (refresh) {
      fetchListContents();
    }
  }

  // Register page-level actions for the global FloatingActionPill
  // (navigation + search only: adding a gift is done from the first row below).
  usePageActions(
    {
      onSearchChange: setSearchQuery,
      searchPlaceholder: 'Rechercher un cadeau…',
      activeNav: 'lists',
    },
    [],
  );

  // Check if current user owns this list and list settings
  const isOwner = appContext.giftList?.ownerId === appContext.loginInfo.id;
  const showTakenToOwner = appContext.giftList?.showTakenToOwner ?? false;

  // ── Cleanup of gifts taken for a long time (owner only) ─────────────────
  // The wording is intentionally neutral so it does not reveal anything when
  // the owner is not supposed to see which gifts are taken.
  const hasOldTakenGifts =
    isOwner &&
    !loading &&
    appContext.giftListContents.some(
      (g) => g.selectedById && g.selectedAt && new Date(g.selectedAt).getTime() < oldTakenCutoff(),
    );

  useEffect(() => {
    if (!hasOldTakenGifts || cleanupProposedRef.current) return;
    const listId = appContext.giftList?.id;
    if (!listId) return;
    try {
      const snoozedUntil = Number(localStorage.getItem(`${CLEANUP_SNOOZE_KEY_PREFIX}${listId}`) ?? 0);
      if (snoozedUntil > Date.now()) return;
    } catch {
      /* ignore storage errors */
    }
    cleanupProposedRef.current = true;
    setCleanupOpen(true);
  }, [hasOldTakenGifts, appContext.giftList?.id]);

  const handleSnoozeCleanup = () => {
    const listId = appContext.giftList?.id;
    if (listId) {
      try {
        localStorage.setItem(
          `${CLEANUP_SNOOZE_KEY_PREFIX}${listId}`,
          String(Date.now() + CLEANUP_SNOOZE_MS),
        );
      } catch {
        /* ignore storage errors */
      }
    }
    setCleanupOpen(false);
  };

  const handleCleanupOldTakenGifts = () => {
    setCleanupOpen(false);
    const listId = appContext.giftList?.id;
    if (!listId) return;

    api.delete(`${apiBaseUrl}/giftlist/${listId}/old-taken-gifts`)
      .then(async (response) => {
        if (!response.ok) {
          showError('Impossible de faire le ménage dans la liste.');
          return;
        }
        const { deleted } = await response.json();
        notificationsActions.push({
          options: { variant: 'success' },
          message: `${deleted} cadeau${deleted > 1 ? 'x' : ''} supprimé${deleted > 1 ? 's' : ''}.`,
        });
        fetchListContents();
      })
      .catch((error) => {
        console.error(`Cannot clean up old taken gifts: ${error}`);
        showError('Impossible de faire le ménage dans la liste.');
      });
  };

  // Favorites first, then available and reserved gifts; ranks order each category.
  const sortedGifts = loading ? [] : sortGifts(appContext.giftListContents);
  const giftsById = new Map(sortedGifts.map(gift => [gift.id, gift]));
  const sameCategoryCollisionDetection: CollisionDetection = (args) => {
    const activeGift = giftsById.get(String(args.active.id));
    if (!activeGift) return [];

    return closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter(container => {
        const overGift = giftsById.get(String(container.id));
        return overGift && giftCategory(overGift) === giftCategory(activeGift);
      }),
    });
  };

  const filteredGifts = sortedGifts.filter(g => {
    // Apply chip filters
    if (activeFilters.length > 0) {
      let matching = false;
      activeFilters.forEach(filter => {
        matching = matching || filter.filterFn(g);
      });
      if (!matching) return false;
    }

    // Apply text search filter on gift name and description
    if (searchQuery.trim() !== '') {
      const q = searchQuery.trim().toLowerCase();
      const nameMatch = g.name.toLowerCase().includes(q);
      const descMatch = g.description?.toLowerCase().includes(q) ?? false;
      if (!nameMatch && !descMatch) return false;
    }

    return true;
  });

  // Reordering needs the complete list so that no hidden gift loses its rank.
  const reorderEnabled = editable
    && viewMode === 'list'
    && activeFilters.length === 0
    && searchQuery.trim() === ''
    && !savingRanks;

  // Render content based on view mode
  let listContents;

  if (loading) {
    const fbIcon = <FacebookLikeCircularProgress />;
    listContents = <EmptyStateCard title="Patience..." caption="La liste se charge. Ca ne devrait pas être très long." icon={fbIcon} />;
  } else if (filteredGifts.length === 0) {
    listContents = <EmptyStateCard title="C'est vide par ici ..." caption={editable ? "Pour ajouter un cadeau à la liste, utilise « Ajouter un cadeau » ci-dessus ou retire des filtres." : "Aucun cadeau ne correspond à ta recherche."} />;
  } else if (viewMode === 'grid') {
    // Grid view
    listContents = filteredGifts.map((oneGift, index) => (
      <Grid size={{ xs: 6, sm: 4, md: 3, lg: 2.4 }} key={`kdo-grid-${index}`}>
        <GiftGridItem
          oneGift={oneGift}
          isOwner={isOwner}
          showTakenToOwner={showTakenToOwner}
          editable={editable}
          currentUserId={appContext.loginInfo.id}
          onClick={() => handleEditGift(oneGift)}
          onDelete={() => handleConfirmDeleteGift(oneGift)}
          onTake={() => toggleSelectGift(oneGift)}
          onFavorite={() => toggleFavorite(oneGift)}
        />
      </Grid>
    ));
  } else {
    // List view
    listContents = filteredGifts.map((oneGift) => (
      <GiftsListItem
        key={`gift-${oneGift.id}`}
        oneGift={oneGift}
        editable={editable}
        isOwner={isOwner}
        showTakenToOwner={showTakenToOwner}
        currentUserId={appContext.loginInfo.id}
        reorderEnabled={reorderEnabled}
        onDelete={() => handleConfirmDeleteGift(oneGift)}
        onTake={() => toggleSelectGift(oneGift)}
        onEdit={() => handleEditGift(oneGift)}
        onFavorite={() => toggleFavorite(oneGift)}
      />
    ));
  }

  // Build filters based on user role
  const giftFilters: Filter<Gift>[] = [];

  // Favorites filter - available for everyone
  giftFilters.push({
    id: 'gifts-favorites',
    label: 'Favoris',
    filterFn: function (item: Gift): boolean {
      return item.isFavorite === true;
    }
  });

  // Taken/non-taken filters - only if not owner or owner wants to see taken gifts
  if (!isOwner || showTakenToOwner) {
    giftFilters.push({
      id: 'gifts-non-taken',
      label: 'Non réservés',
      filterFn: function (item: Gift): boolean {
        return item.selectedById === null;
      }
    });
    giftFilters.push({
      id: 'gifts-taken',
      label: 'Réservés',
      filterFn: function (item: Gift): boolean {
        return item.selectedById !== null;
      }
    });
  }

  // Scroll back to the top whenever the active filters or search query change
  useEffect(() => {
    listViewRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    gridViewRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [searchQuery, activeFilters]);

  const onGiftFilterChange = useCallback((activeFilterIds: string[]) => {
    const newActiveFilters = giftFilters.filter(f => activeFilterIds.includes(f.id));
    setActiveFilters(newActiveFilters);
  }, []);

  return (
    <Box display="grid" gridTemplateColumns="1fr" gridTemplateRows="auto 1fr" p={2} width="100%" height="calc(100vh - 64px)" position="relative" sx={{ overflowX: 'hidden' }}>
      {/* Filter bar and view toggle.
          minWidth:0 is required on this grid item: grid items default to
          min-width:auto, so the chips + segmented control would widen the 1fr
          column beyond the screen and every list row below would overflow on
          the right (same fix as in GiftListsList). */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, mb: 2, minWidth: 0 }}>
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <FilterBar<Gift> onFiltersChange={onGiftFilterChange} filters={giftFilters} />
        </Box>
        <SegmentedControl
          className="kdo-segmented"
          aria-label="mode d'affichage"
          segments={VIEW_MODE_LABELS}
          selected={VIEW_MODES.indexOf(viewMode)}
          onChange={(index) => handleViewModeChange(VIEW_MODES[index])}
        />
      </Box>

      {/* Content area */}
      {viewMode === 'list' ? (
        <Box ref={listViewRef} sx={{ m: '0px', mt: '10px', pb: FLOATING_ACTION_PILL_CLEARANCE, overflowY: 'auto', overflowX: 'hidden', minHeight: 0, minWidth: 0 }}>
          {/* Creating a gift is done from here, not from the floating pill. */}
          {editable && <AddActionSection label="Ajouter un cadeau" onClick={handleAddGift} />}
          <List sx={{ m: '0px', minWidth: 0, ...nestedListSx }}>
            <DndContext
              sensors={sensors}
              collisionDetection={sameCategoryCollisionDetection}
              modifiers={[restrictToVerticalAxis]}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={filteredGifts.map(gift => gift.id)}
                strategy={verticalListSortingStrategy}
              >
                {listContents}
              </SortableContext>
            </DndContext>
          </List>
        </Box>
      ) : (
        <Box ref={gridViewRef} sx={{ m: '0px', mt: '10px', pb: FLOATING_ACTION_PILL_CLEARANCE, overflowY: 'auto', overflowX: 'hidden', minHeight: 0, minWidth: 0 }}>
          {editable && <AddActionSection label="Ajouter un cadeau" onClick={handleAddGift} />}
          <Grid container spacing={2}>
            {listContents}
          </Grid>
        </Box>
      )}

      <GiftForm gift={gift} editable={editable} open={giftEditorOpen} onClose={handleCloseGiftForm} />

      <ConfirmAlert
        open={cleanupOpen}
        onCancel={handleSnoozeCleanup}
        onConfirm={handleCleanupOldTakenGifts}
        title="Faire le ménage ?"
        message="Supprimer les cadeaux offerts depuis plus de 6 mois ? C'est irréversible !"
        confirmLabel="Supprimer"
        cancelLabel="Plus tard"
      />

      <ConfirmAlert
        open={confirmDeleteOpen}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={handleDeleteGift}
        title="Effacer ce cadeau ?"
        message="Attention c'est irréversible !"
        confirmLabel="Effacer"
      />
    </Box>
  );
};

export default GifsList;
