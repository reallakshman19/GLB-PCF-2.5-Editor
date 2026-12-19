# Support inventory report: evidence and work queue

- [x] Identify the host pipe section separately from support hardware. Read the linked segment's actual section, including local overrides. Never treat an attachment projection's OD or wall as a hardware dimension.
- [x] Separate function-only, unresolved authored geometry, modelled hardware, catalogue-only, and mass-only states. Unspecified dry mass stays empty; explicit zero is known.
- [x] Keep existing CSV column positions. Three fields are appended: Support hardware status, Host pipe OD (mm), Host pipe wall (mm). Old Actual OD/wall and Outlet OD/wall are blank for SUPPORT rows; other parts retain their values.
- [x] Add a support schedule link in the inventory. Label the table and printable CSV as a human-readable summary. They do not carry every restraint axis or spring parameter. ENG25D remains the native handoff. No restraint, model, quantity-kernel, native-format, or catalogue change.
- [x] Add regression controls for a local host override, cache refresh after a segment edit, no host, valid plate, incomplete plate, unassigned solid, catalogue-only, explicit mass zero, and streamed CSV parity.
- [x] Local validation: 188 Node checks plus staged Chromium on the native and macro-built 8-inch header. Eight support rows relabeled, 32 other occurrence rows unchanged across all existing columns, seven restraint entries per model and both schedule CSVs byte-identical to baseline. A temporary 4 mm line-stop gap changed only the schedule; undo restored the exact model. Both exports used the actual browser worker. No Windows acceptance claimed.
- [ ] Hosted runtime/Windows/browser and Pages packaging: verify the exact draft head; no merge or rollout in this workstream.
