# Dimensions on the piping model

In **3D Edit → Annotation**, select **Elevation difference (ΔZ)**. Enter
the two measured points, then a third XYZ point whose X and Y place the
vertical dimension line. The third point never contributes to the
measurement. Use a positive text height in millimetres. Inspect elevation
dimensions in a side or 3D view, not in a top plan projection.

Macro Terminal equivalents (all coordinates in millimetres):

```text
ENG_DIM LINEAR 0,0,3000 16000,0,3000 8000,-2400,3000 H=140
ENG_DIM ALIGNED 3500,0,3000 3500,2400,3000 2700,1200,3000 H=140
ENG_DIM ELEVATION 5500,0,3000 5500,0,4250 6100,0,3700 H=140
```

`ENG_DIM RADIUS` takes two XYZ points. All modes create a guide on the
engineering project, not an entity in the separate native CAD document.
The dimension takes one step in the normal project Undo/Redo stack.

The elevation mode measures absolute vertical difference, not 3D length.
Linear and aligned plan modes retain their previous semantics. Guides
are non-associative: moving a pipe after placing a dimension does **not**
update that dimension. Save the project to keep typed, editable guide
definitions in ENG25D. UXML preserves the typed guide; DXF export uses
explicit line/text geometry instead of a native associative dimension.

Acceptance: check 16,000/2,400/1,450 mm in plan and a 1,250 mm rise by
both entry paths. Also verify a 3,000 mm horizontal offset plus a
1,250 mm rise still gives 1,250 mm, not the 3,250 mm sloped length;
equal elevations and malformed coordinates fail without changing
the model or its history.
