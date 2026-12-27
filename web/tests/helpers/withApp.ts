import { createElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { AppProvider } from '@/components/layout/AppProvider';

/** The element with what the app puts around every page: a router, and Pergola's words and mask. */
export const withApp = (element: ReactNode, path = '/') =>
  createElement(
    MemoryRouter,
    { initialEntries: [path] },
    createElement(AppProvider, null, element)
  );
