import { useState } from 'react';

import { Slide } from '@mui/material';

import Meta from '@/components/Meta';
import { ShopiaChat } from '@/components/Shopia';
import { FullSizeTopCenteredFlexBox } from '@/components/styled';
import ProtectedRoute from '@/routes/ProtectedRoute';
import { usePageActions } from '@/sections/FloatingActionPill';

export function ShopiaPage() {
  const [searchQuery, setSearchQuery] = useState('');

  // The search button of the floating pill searches in the conversation (the
  // chat has its own input to write to Shopia).
  usePageActions(
    {
      onSearchChange: setSearchQuery,
      searchPlaceholder: 'Rechercher dans la conversation…',
    },
    [],
  );

  return (
    <ProtectedRoute>
      <Meta title="Shopia" description="Shopia, ton assistante pour trouver le cadeau parfait." />
      <Slide direction="left" in={true} timeout={500}>
        <FullSizeTopCenteredFlexBox>
          <ShopiaChat searchQuery={searchQuery} />
        </FullSizeTopCenteredFlexBox>
      </Slide>
    </ProtectedRoute>
  );
}
