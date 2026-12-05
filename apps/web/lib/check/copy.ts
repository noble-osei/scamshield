/** Fixed user-facing copy from spec web/0002. Kept in one place so tests can scan it. */
export const COPY = {
  networkError: "We couldn't reach ScamShield. Check your connection and try again.",
  genericError: 'Something went wrong on our side. Please try again in a moment.',
  unreadableResult: "We couldn't read the result. Please try again.",
  degraded:
    "Our AI review wasn't available, so only automatic checks ran. Treat this result with extra care.",
  low: "No strong warning signs found. That isn't a guarantee.",
  loadFailed: "We couldn't open your result. Check your connection and try again.",
  retry: 'Try again',
  emptyResult: "There's no check to show here.",
  thanks: 'Thanks, noted.',
  steps: ['Reading message', 'Checking links', 'Weighing evidence'],
  checking: 'Checking…',
  ghDomainAge: 'Domain age: not available for .gh addresses',
  domainAge: 'Domain age: not available',
} as const;

export function cooldownMessage(seconds: number): string {
  return `You can try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`;
}
