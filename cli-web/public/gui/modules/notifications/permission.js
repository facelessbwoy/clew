/**
 * Notification category: Clew surfaced a question or permission prompt.
 * `tag` includes the request id so re-renders of the same prompt replace
 * the notification instead of stacking duplicates.
 */
export const permission = {
  id: 'permission',
  label: 'Permission requests',
  prefKey: 'notifyPermission',
  build(payload = {}) {
    const what = payload.displayName || payload.title || payload.toolName || 'a request';
    return {
      title: 'Clew',
      body: `Waiting for permission: ${what}`,
      tag: payload.requestId ? `clew-perm-${payload.requestId}` : 'clew-permission',
    };
  },
};
