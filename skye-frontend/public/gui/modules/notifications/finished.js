/**
 * Notification category: assistant reply finished a turn.
 */
export const finished = {
  id: 'finished',
  label: 'Finished responses',
  prefKey: 'notifyFinished',
  build() {
    return {
      title: 'Skye',
      body: 'Response finished.',
      tag: 'clew-finished',
    };
  },
};
