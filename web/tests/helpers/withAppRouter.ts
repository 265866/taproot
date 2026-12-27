import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom';
import { AppNotices } from '@/components/layout/AppNotices';
import { AppProvider } from '@/components/layout/AppProvider';

/**
 * An app of a few pages, for what `withApp` cannot do: holding a navigation. The notices stay when a
 * page is left, as in the app. `shell` is drawn around the pages.
 */
export const createApp = (
  pages: Record<string, ReactNode>,
  start: string[],
  shell: ReactNode = createElement(Outlet)
) => {
  const router = createMemoryRouter(
    [
      {
        element: createElement(AppProvider, null, shell, createElement(AppNotices)),
        children: Object.entries(pages).map(([path, element]) => ({ path, element })),
      },
    ],
    { initialEntries: start }
  );
  return { router, element: createElement(RouterProvider, { router }) };
};
