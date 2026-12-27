import i18n from '@/i18n';
import { apiClient } from '@/services/api/client';
import { normalizeAuthFilesResponse } from '@/services/api/authFiles';
import type { AuthFileItem, AuthFilesResponse } from '@/types';

/**
 * Reads the credentials. The API client's own list turns an answer without one into an empty list,
 * which would say that every account is gone. The server always sends the list and the time it was
 * read at, so without them the read has failed.
 */
export async function readCredentials(): Promise<AuthFileItem[]> {
  const payload = await apiClient.get<AuthFilesResponse | undefined>('/credentials');
  const answer = Array.isArray(payload?.files) ? normalizeAuthFilesResponse(payload) : null;
  if (!answer || (answer.files.length === 0 && !answer.observedAt)) {
    throw new Error(
      i18n.t('auth_files.incomplete_list', {
        defaultValue: 'The server sent an answer without the list of accounts.',
      })
    );
  }
  return answer.files;
}
