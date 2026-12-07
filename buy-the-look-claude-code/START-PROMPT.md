Paste everything below the line into Claude Code in VS Code, with this `buy-the-look-claude-code` folder copied into the root of the beyondbeauty.co.ke repo. Fill in `docs/03-test-looks.md` first if you can.

---

We're building the **Buy the Look** feature for beyondbeauty.co.ke, starting with the product page. Everything you need is in the `buy-the-look-claude-code/` folder:

- `docs/01-spec-buy-the-look-v2.md` — the product and design spec (source of truth for behaviour, copy and rules)
- `docs/02-implementation-plan.md` — the phases and checkpoints to follow
- `docs/03-test-looks.md` — the products I want to test with, and the test checklist
- `design/` — the V2 designs: PNG screens, browser-openable HTML, the original artboard source, and the design-system CSS and tokens (read `design/README.md`)

How I want you to work:

1. Read the three docs and `design/README.md`, and look at every PNG in `design/screens/` before touching code.
2. Do **Phase 0** of the plan only: explore the codebase, confirm or correct the assumptions in spec section 6, find where the free-delivery threshold and fees live, and check which design-system classes the site already has. Make no code changes yet.
3. Then stop and give me Checkpoint 0: a short plan listing the files you'll change, anything in the spec that doesn't match the code, and your questions. Wait for my OK before Phase 1.
4. After that, work phase by phase and stop at every checkpoint with screenshots (390px, 834px, 1440px) next to the matching design PNG.

Ground rules:

- Mobile first, and match the V2 designs exactly. Use the existing design-system classes and tokens; port missing rules from `design/styles/bundle.css` rather than inventing styles.
- Don't build anything from the old inline-panel or accordion designs.
- Products without a look must behave exactly as they do now.
- Keep all test looks at Status = Preview so customers can't see them; I'll test with `?looks=preview`.
- Ask before creating or changing anything in Airtable, and before any push or deploy. Work on a `feature/buy-the-look` branch with small commits.
- If `docs/03-test-looks.md` has no products filled in, ask me for them at Checkpoint 0.
