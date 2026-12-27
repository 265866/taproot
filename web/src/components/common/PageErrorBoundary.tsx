import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useRouteError } from 'react-router-dom';
import { Button, ErrorState, Page } from 'pergola';
import { usePageFrame } from '@/components/layout/pageFrame';
import { getErrorMessage } from '@/utils/helpers';

/** What failed, the reason, and a reload. */
export function PageErrorView({ error }: { error: unknown }) {
  const { t } = useTranslation();
  return (
    <ErrorState
      look="page"
      title={t('shell.page_error_title')}
      error={getErrorMessage(error) || undefined}
      note={t('shell.page_error_body')}
      action={
        <Button variant="primary" onClick={() => window.location.reload()}>
          {t('shell.page_error_reload')}
        </Button>
      }
    />
  );
}

/** The router's last resort, for an error outside any page (the shell or the connection gate). */
export function AppErrorScreen() {
  const error = useRouteError();
  return (
    <main>
      <PageErrorView error={error} />
    </main>
  );
}

/** The error in the page's place, under its strip. */
function FailedPage({ error }: { error: unknown }) {
  return (
    <Page {...usePageFrame()} headline={false}>
      <PageErrorView error={error} />
    </Page>
  );
}

interface PageErrorBoundaryProps {
  /** A new value (the page's path) clears the error, so navigating away recovers. */
  resetKey: string;
  children: ReactNode;
}

interface PageErrorBoundaryState {
  error: unknown;
  resetKey: string;
}

/** Keeps a page's failure (a chunk that will not load, a render error) inside the page area. */
export class PageErrorBoundary extends Component<PageErrorBoundaryProps, PageErrorBoundaryState> {
  state: PageErrorBoundaryState = { error: null, resetKey: this.props.resetKey };

  static getDerivedStateFromError(error: unknown): Partial<PageErrorBoundaryState> {
    return { error: error ?? new Error('Unknown error') };
  }

  static getDerivedStateFromProps(
    props: PageErrorBoundaryProps,
    state: PageErrorBoundaryState
  ): Partial<PageErrorBoundaryState> | null {
    return props.resetKey === state.resetKey ? null : { error: null, resetKey: props.resetKey };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('Page failed to render:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <FailedPage error={this.state.error} />;
  }
}
