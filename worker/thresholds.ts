// Its own module so the page can print the thresholds and the alert's choices without the worker's code.

/** A quick exit is a measured visit under this many seconds, on one page, with no tap. */
export const QUICK_SECONDS = 10;
/** A visit stayed when it saw a second page, or was this long in view, or had this many taps. */
export const STAYED_SECONDS = 60;
export const STAYED_TAPS = 3;

/** The numbers the alert can be at, and the one it starts at (specs/alerts.spec.md). */
export const ALERT_CHOICES = [10, 25, 50, 100, 250] as const;
export const ALERT_AT = 25;
/** The schedule in wrangler.jsonc, for the screen to say how often a check runs. */
export const CHECK_MINUTES = 5;
