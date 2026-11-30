"use client";

import Box from "@mui/material/Box";
import { EmptyState, Ident, TextLink } from "@/components/ui";

export default function NotFound() {
  return (
    <Box sx={{ display: "grid", minHeight: "100dvh", placeItems: "center", px: 2 }}>
      <EmptyState
        titleAs="h1"
        title={
          <>
            <Ident sx={{ display: "block", mb: 1, color: "text.muted", fontWeight: 400 }}>404</Ident>
            This page doesn&apos;t exist
          </>
        }
        action={
          <TextLink href="/" sx={{ fontWeight: 500 }}>
            Go to your start page
          </TextLink>
        }
        sx={{ maxWidth: 384 }}
      >
        The address may be mistyped, or the page has moved.
      </EmptyState>
    </Box>
  );
}
