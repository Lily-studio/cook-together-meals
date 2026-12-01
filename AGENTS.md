<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Keep the public homepage’s premium dimensional presentation CSS-driven and isolated to the landing route so authenticated app behavior remains unchanged.
- Mount one persistent Lily conversation view in the root assistant host; the Talk route and floating panel reuse it so hiding or navigating never forks conversation state or cancels active actions.
- Derive assistant page context in the browser and pass it through the existing authenticated Lily command; never create a second assistant endpoint or conversation store.
- Use manifest-only home-screen installation with one root installation provider; do not add app-shell service workers or offline caches unless offline use is explicitly requested, to preserve fresh pages, sessions, and preview safety.
- Render Lily through one hierarchical cut-out character rig; reuse its independent neck, shoulder, hair and face layers across surfaces to keep identity and motion consistent.
- Plate analysis uses the existing direct OpenAI secret server-side; confirmed scanner writes use existing food_logs with a stable request UUID and authenticated ownership, so diary totals remain one source of truth.
- Optional read-aloud uses device speech events to drive the existing character rig; never start speech automatically or introduce a paid voice provider.
- Centralize component-based serving factors and estimated fixed-component nutrition in shared-portions; stored portion multipliers represent accompaniments so existing plan records need no schema migration.
- Planned grocery rows are derived only by the root GrocerySync (upcoming uncooked plan entries minus pantry stock via planner.plannedGroceries/reconcileGrocery); no other code writes non-manual grocery rows, so lists cannot drift from the plan.
- Recipe photos come only from recipes.image_url; never keyword-match stock photos to recipes, because a wrong photo misleads.
- Grocery photo scanning uses the existing direct OpenAI secret server-side and writes to pantry_items only after user confirmation through grocery-scan.mergePurchases, which tops up matching stock instead of inserting duplicates and never fills unknown quantities or dates.
- Recipe lists pass through recipe-unique.uniqueRecipes and Lily's recipe saves skip titles the household already owns, so one meal appears once.

