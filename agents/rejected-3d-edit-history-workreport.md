# Rejected 3D Edit history (GLB-30)

The constrained endpoint solver already returned a warning without a geometry change. The live worker nevertheless sent a normal publication receipt and the history store recorded that warning as a model transaction. A rejected edit from an empty project created an undo record, and one made after Undo could clear Redo.

The store now retains history for a diagnostic-only patch. The worker receipt marks that publication explicitly; the UI replica applies only diagnostics instead of constructing a new model or selection for it. The change does not weaken geometric constraints and does not suppress selection or real model transactions.

25 targeted tests passed, spanning ordinary synchronous and asynchronous dispatch, authoritative worker receipts, and existing history/hydration paths. Installed Windows Chrome exercised the real 8-inch 3D Edit dialog: three rejected collapses preserved the exact model and both stacks, the warning still appeared, and one valid change remained exactly undoable and redoable. The private fixtures and receipts are not committed. No solver defaults, release, or deployment.
