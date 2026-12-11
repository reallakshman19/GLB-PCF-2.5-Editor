# Default Dark Theme — owner-approved change

Mission: use existing Dark Theme (NavisDark), not Draft Dark, as the default viewer selection. PR33 already merged externally; current Main 591b8ab51978cc40b54c74f919412b877c79ff35. Change HTML selected option and remove conflicting viewer-store initializer override; preserve all six theme options, existing application shell theme preference and renderer behavior. No new preference policy. Test state default and explicit alternatives. No geometry changes. Owner explicitly requested merge. Actual browser/deployment results to be checked separately.
