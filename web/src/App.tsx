import { Outlet, RouterProvider, createHashRouter } from 'react-router-dom';
import { AppNotices } from '@/components/layout/AppNotices';
import { AppProvider } from '@/components/layout/AppProvider';
import { MainLayout } from '@/components/layout/MainLayout';
import { AppErrorScreen } from '@/components/common/PageErrorBoundary';
import { ConnectionGate } from '@/router/ConnectionGate';
import { installEditedHashGuard } from '@/hooks/useUnsavedChangesGuard';

function RootShell() {
  return (
    <>
      <AppNotices />
      <Outlet />
    </>
  );
}

installEditedHashGuard(window);

const router = createHashRouter([
  {
    element: <RootShell />,
    errorElement: <AppErrorScreen />,
    children: [
      {
        path: '/*',
        element: (
          <ConnectionGate>
            <MainLayout />
          </ConnectionGate>
        ),
      },
    ],
  },
]);

function App() {
  return (
    <AppProvider>
      <RouterProvider router={router} />
    </AppProvider>
  );
}

export default App;
