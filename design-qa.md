# Kivo Sidebar And Workbench Design QA

## Comparison Target

- Kimi layout reference: `screenshots/reference-kimi-home-1280x720.png`
- User-reported broken collapse state: `screenshots/reference-sidebar-collapse-problem.png`
- Kivo expanded workbench: `screenshots/qa-sidebar-expanded-1280x720.png`
- Kivo collapsed workbench: `screenshots/qa-sidebar-collapsed-1280x720.png`
- Final unified welcome state: `screenshots/qa-start-welcome-1280x720.png`
- Final unified expanded start state: `screenshots/qa-start-workbench-1280x720.png`
- Responsive workbench: `screenshots/qa-workbench-1366x900.png` and `screenshots/qa-workbench-1440x900.png`
- Keyboard tooltip state: `screenshots/qa-tooltip-keyboard-1440x900.png`
- Dark welcome state: `screenshots/qa-welcome-dark-1440x900.png`
- Collapsed first-level page: `screenshots/qa-knowledge-collapsed-1440x900.png`
- Final conversation scroll state: `screenshots/qa-conversation-scroll-layout-final.png`
- Primary viewport: `1280 x 720`, light theme, expanded and collapsed empty-workbench states.
- Additional viewports: `1366 x 900` and `1440 x 900`, light theme; `1440 x 900`, dark theme.

Kimi redirected to its public home surface in the available browser session, so the comparator evidence covers its composer density, centered content column, compact controls, and fully hidden collapsed sidebar. It does not claim access to the signed-in conversation represented by the supplied chat URL.

## Full-View Comparison Evidence

The Kimi reference and both Kivo sidebar states were opened together in one comparison input at the same `1280 x 720` viewport. The comparison confirmed:

- Kivo now follows Kimi's fully hidden collapsed-sidebar pattern instead of keeping a narrow icon rail.
- The collapsed content column re-centers naturally and no longer depends on fixed horizontal translations.
- The Kivo composer and shortcut row keep the product's existing brand hierarchy while using a tighter Kimi-like density.
- Welcome and expanded start states now share the same rendered Logo, Composer, shortcut row, width, height, and draft state; expanding the sidebar changes position and reveals context instead of swapping to a smaller visual system.
- The expanded sidebar remains intentionally product-specific because Kivo needs recent sessions plus five first-level feature entries that do not exist in the public Kimi home state.

## Focused Region Comparison Evidence

- `screenshots/reference-sidebar-collapse-problem.png` versus `screenshots/qa-sidebar-collapsed-1280x720.png`: the clipped Logo, oversized blue new-chat rail, duplicated tooltip, and crowded navigation track are gone; only a 32 px expand control remains at the top left.
- `screenshots/qa-tooltip-keyboard-1440x900.png`: the Portal tooltip remains visible for keyboard focus, stays inside the viewport, and is paired with a clear focus outline.
- `screenshots/qa-start-welcome-1280x720.png` versus `screenshots/qa-start-workbench-1280x720.png`: the Logo stays `270 × 83`, the Composer stays `860 × 136`, and the shortcut row stays `860 × 36`; the Composer moves only about 3 px vertically while the sidebar and greeting unfold.
- `screenshots/qa-welcome-dark-1440x900.png`: the same raster Logo asset is reused in dark mode with a theme-only readability filter; no alternate Logo asset or screenshot background was introduced.
- `screenshots/qa-knowledge-collapsed-1440x900.png`: the first-level page header keeps a stable expand-control slot and the content remains usable with the sidebar hidden.
- `screenshots/qa-conversation-scroll-layout-final.png`: after the `ResizeObserver` correction, the long-conversation viewport reaches a measured `0` px distance from the bottom while preserving the user's position after a deliberate upward scroll.

## Findings

No actionable P0, P1, or P2 visual differences remain for the requested sidebar, workbench, responsive, tooltip, and theme scope.

- [P3] Kivo intentionally has more product controls above and below the composer than Kimi's public home surface.
  - Classification: expected product difference; Kivo retains import, knowledge-base mode, tools, shortcuts, and local-security copy required by its MVP.
- [P3] The automated 1280 px expanded screenshot shows a focus-visible outline on the theme control after keyboard-style browser activation.
  - Classification: expected accessibility state. Ordinary pointer interaction does not need this state to persist, and the collapsed-state handoff screenshot is focus-neutral.
- [P3] Lucide glyph contours differ from Kimi's proprietary icon set.
  - Classification: accepted because Kivo consistently uses the requested Lucide family and preserves meaning, target size, and alignment.

## Interaction And Accessibility Checks

- Expanded and collapsed sidebar states were exercised through the rendered browser UI at `1280 x 720` and `1440 x 900`.
- The sidebar keeps one stable DOM tree; only its width, opacity, transform, and interaction state change during collapse.
- The collapsed sidebar is inert and `aria-hidden`; the standalone expand button exposes `aria-expanded` and a visible keyboard tooltip.
- Recent conversations are the only scrollable sidebar region; the Logo, feature navigation, and user entry remain fixed.
- Session and user menus close on Escape and restore focus to their trigger.
- Session menus render through a fixed Portal so the final visible conversation cannot clip rename/delete actions; menu and Composer popovers support Arrow keys, Home, End, Escape, and trigger-focus restoration.
- Composer knowledge-base and mode popovers are mutually exclusive, focus the current option when opened, and restore focus after choosing or dismissing an option.
- Theme switching and help live in the sidebar user menu instead of appearing as three unrelated top-right controls. The help dialog renders above tooltips, focuses its close action on open, and restores the help trigger after Escape.
- Packaged Electron on macOS applies a 64 px title-bar safe offset to standalone left controls; the localhost web preview keeps the original Kimi-like alignment.
- Knowledge Base navigation was opened and verified in both expanded and collapsed layouts.
- Light and dark themes were switched through the rendered UI. The welcome background, workbench surfaces, shared Logo, text, controls, and cards all remained readable.
- Browser console review after the final navigation pass returned no warnings or errors.
- Long-conversation layout growth is observed with `ResizeObserver`: bottom-follow is corrected to a measured `0` px distance when the user is already near the end, while a deliberate upward scroll is not forced back down.
- `prefers-reduced-motion` remains supported by the existing global motion rules and component tests.

## Comparison History

### Iteration 1: Collapse Structure

- Earlier P1: collapse replaced the expanded sidebar with a second compact component tree, causing controls to jump, the Logo to clip, and a large new-chat button to dominate the rail.
- Fix: retained one sidebar DOM tree, made only the session list scroll, and animated the shell with a shared cubic-bezier transition.
- Post-fix evidence: `screenshots/qa-sidebar-expanded-1280x720.png` and `screenshots/qa-sidebar-collapsed-1280x720.png`.

### Iteration 2: Kimi Pattern And Control Density

- Earlier P1: the first compact redesign still kept a 78 px icon rail, while the observed Kimi state hides the sidebar completely.
- Fix: collapsed width and flex-basis now reach zero; a separate 32 px expand control remains in the page corner. New-chat, sessions, navigation, and user controls were reduced to a more consistent density.
- Post-fix evidence: `screenshots/reference-kimi-home-1280x720.png` and `screenshots/qa-sidebar-collapsed-1280x720.png`.

### Iteration 3: Tooltips, Focus, And Responsive Layout

- Earlier P2: native `title` and a CSS pseudo-tooltip appeared together; keyboard users lacked a reliable visible tooltip after the duplicate was removed.
- Earlier P2: fixed shortcut-card tracks overflowed at common 1366/1440 widths, and conditional page-header controls could make titles jump.
- Fix: added a single Portal tooltip for pointer and keyboard focus, used five flexible grid tracks, reserved an animated header control slot, and restored Escape focus for menus.
- Post-fix evidence: `screenshots/qa-tooltip-keyboard-1440x900.png`, `screenshots/qa-workbench-1366x900.png`, and `screenshots/qa-workbench-1440x900.png`.

### Iteration 4: Final Theme And Copy Fit Recheck

- Earlier P2: the navy Logo wordmark was nearly invisible on the dark canvas.
- Earlier P2: the longest shortcut title was ellipsized at 1366/1440 widths.
- Fix: applied a dark-theme readability filter to the same shared Logo asset and allowed the large-card title to wrap with a smaller optical size.
- Post-fix evidence: `screenshots/qa-welcome-dark-1440x900.png`, `screenshots/qa-workbench-1366x900.png`, and `screenshots/qa-workbench-1440x900.png`.

### Iteration 5: Conversation Bottom-Follow Recheck

- Earlier P2: asynchronous message layout growth could leave a long conversation approximately 55 px above its true bottom after the initial scroll.
- Fix: observed scroll-content resizing and scheduled a final bottom correction only when the viewport was already near the end; deliberate upward scrolling remains under user control.
- Post-fix evidence: `screenshots/qa-conversation-scroll-layout-final.png`, with a measured final distance from bottom of `0` px.

### Iteration 6: Unified Start Surface And Natural Sidebar Transition

- Earlier P1: the welcome page used a larger Logo and pill shortcuts while the expanded workbench mounted a separate page with a smaller Logo, narrower Composer, and card shortcuts. The content was also anchored by fixed top padding, making both states feel top-heavy and causing a visible scale jump during expansion.
- Fix: replaced the two independently mounted pages with one persistent `StartPage`. The Logo, Composer, shortcut row, draft state, and layout node identities now survive the welcome-to-workbench transition. The sidebar remains mounted at zero width on home and expands over `320 ms`; the greeting opens with the same easing while vertical padding compensates for its height.
- Final 1280 × 720 measurements: welcome/expanded Logo `270 × 83`; Composer `860 × 136`; shortcuts `860 × 36`; Composer Y position `279 px` versus `282 px`. No horizontal or vertical document overflow was observed.
- The centered welcome state moved down from a roughly `208 px` Composer Y position to `279 px`, matching the supplied Kimi density more closely without returning to oversized controls.
- Post-fix evidence: `screenshots/qa-start-welcome-1280x720.png` and `screenshots/qa-start-workbench-1280x720.png`.

## Verification

- `pnpm verify`: passed.
- TypeScript: passed for main/preload and renderer configurations.
- Vitest: 24 files, 113 tests passed.
- Electron Vite production build: passed for main, preload, and renderer.
- `git diff --check`: passed.

## Iteration 7: Primary Navigation Before Conversation History

Comparison target:

- User shortcut-task crop: `/var/folders/sl/k_d2j8r125v0tr0c21phtrgr0000gn/T/TemporaryItems/NSIRD_screencaptureui_JPeLLB/截屏2026-07-22 上午9.19.53.png`.
- Expanded implementation: `/private/tmp/kivo-sidebar-after-1672x941.png`.
- Responsive implementation: `/private/tmp/kivo-sidebar-after-1280x720.png`.
- Combined focused and full-view evidence: `/private/tmp/kivo-sidebar-design-comparison.png`.
- States: light theme, expanded workbench, five visible recent conversations.
- Viewports: `1672 × 941` and `1280 × 720`.

The supplied source image is a focused crop of the shortcut-task row. It verifies that the four fixed task launchers and the details entry remain present; the sidebar hierarchy follows the user's explicit latest instruction.

- Earlier P1: “快捷任务” appeared both in the composer launcher and as primary sidebar navigation, although both surfaces used the same four fixed task definitions.
- Earlier P1: recent conversations preceded product navigation, contrary to the requested information hierarchy and keyboard reading order.
- Fix: removed only the sidebar `快捷任务` entry while retaining the four launcher buttons, the `skills` route, and the `更多` details action.
- Fix: moved product navigation before the recent-conversations region in the DOM, then tightened the history gap from 28 px to 18 px and to 14 px on shorter windows.
- Post-fix evidence: the combined comparison shows the task launcher unchanged, product navigation directly below “新建对话”, and recent conversations below navigation.
- Responsive evidence: at `1280 × 720`, navigation occupies y=147–307, recent conversations y=321–648, the user control ends at y=707, and document width remains exactly 1280 px with no horizontal overflow.

Iteration 7 fidelity recheck:

- Fonts and typography: existing Kivo font sizes, weights, line heights, truncation, and hierarchy are unchanged.
- Spacing and layout rhythm: primary navigation is fixed above the flexible, independently scrollable conversation region; the user area stays pinned to the bottom.
- Colors and visual tokens: unchanged and still sourced from the existing CSS variables.
- Image quality and asset fidelity: the shared Kivo logo and Lucide icons are unchanged; no asset was replaced or approximated.
- Copy and content: the duplicate sidebar label is removed; all four task names and `更多` remain unchanged and functional.
- Interaction and accessibility: collapse/re-expand preserve one navigation tree, navigation precedes history in the accessibility tree, `更多` opens the full task-details page, and browser console review returned no warnings or errors.

No remaining P0, P1, or P2 findings for Iteration 7.

- [P3] With only five visible conversations on a tall display, `查看全部对话` remains aligned near the bottom of the history region. This preserves a stable footer action but can be revisited if a denser history list is preferred.

## Latest Verification

- `pnpm verify`: passed.
- TypeScript: passed for main/preload and renderer configurations.
- Vitest: 24 files, 113 tests passed.
- Electron Vite production build: passed for main, preload, and renderer.
- `pnpm pack:mac`: passed after running outside the restricted sandbox required by electron-builder's local proxy/cache access.
- `git diff --check`: passed.

## Iteration 8: Dynamic Assistant Avatar

### Comparison target

- Source visual truth: `src/renderer/public/brand/kivo-logo.png`
- Secondary layer reference: `/Users/lez/Downloads/ChatGPT Image 2026年7月22日 10_23_07.png` (checkerboard is baked into RGB pixels; not shipped)
- Focused source-versus-render comparison: `design-qa-assets/logo-source-vs-implementation.png`
- Browser-rendered implementation evidence:
  - `design-qa-assets/welcome-1672x941.png`
  - `design-qa-assets/welcome-1280x720.png`
  - `design-qa-assets/workbench-1280x720.png`
  - `design-qa-assets/conversation-history-1280x720.png`
  - `design-qa-assets/conversation-thinking-1280x720.png`
  - `design-qa-assets/conversation-dark-1280x720.png`
- Viewports: 1672 × 941 and 1280 × 720
- States reviewed: welcome idle, workbench idle, historical/static assistant, thinking/current assistant, light theme, dark theme

### Full-view comparison evidence

The welcome, workbench and conversation captures show that replacing the old icon with the layered avatar does not change the established page composition, composer position, sidebar width, message measure or responsive behavior. At 1280 × 720, persistent controls remain visible without overlap. At 1672 × 941, the brand lockup retains the existing centered scale and spacing.

### Focused region comparison evidence

`design-qa-assets/logo-source-vs-implementation.png` places the original PNG and the rendered `BrandLogo` in the same image at the same display width. The robot/wordmark ratio, antenna, ear placement, two vertical eyes, blue input mark, split navy/blue output path and inter-mark spacing are preserved. The wordmark remains the original raster asset; only the robot is replaced by the layered SVG required for state animation.

### Required fidelity surfaces

- Fonts and typography: unchanged by this task; the original raster wordmark remains in use, so its letterforms and blue `i` dot are preserved exactly.
- Spacing and layout rhythm: the `BrandLogo` frame dimensions remain 310 × 95, 270 × 83 and 137 × 44. Message avatar wrappers stay 40 × 40, preventing text reflow when the inner avatar changes from active 40px to historical 32px.
- Colors and tokens: light-mode navy/blue/white match the supplied brand values. Dark mode now separates shell and facial-detail tokens so the shell stays visible against `#10141c` while eyes and the output detail remain legible on the white face.
- Image quality and asset fidelity: no screenshot, generated checkerboard image, GIF, video or canvas is shipped. The original wordmark asset is reused and the robot geometry is vector-based at every supported size.
- Copy and content: readable state labels are present for reading, thinking, generating, tool execution and tool confirmation; the existing product copy and page hierarchy are unchanged.

### Interaction and accessibility checks

- Welcome → expanded workbench → historical conversation → new streamed response was exercised in the in-app browser.
- The live request showed a single animated 40px Kivo avatar and visible `Kivo 正在思考` text; all historical 32px avatars remained static.
- Tool-confirmation and all seven avatar state mappings are covered by component/page tests; the web mock's generating phase is too brief for a reliable screenshot, so its event-to-state transition is asserted in automated tests instead of claimed as visual evidence.
- Decorative historical avatars are hidden from the accessibility tree; active states retain readable labels.
- Reduced motion, document visibility, element visibility, compact mode and timer cleanup are covered by automated tests.
- Browser console errors checked: none.

### Comparison history

#### Avatar QA Iteration 1

- [P1] Dark-theme message avatars lost their navy shell against the app background.
  - Fix: split shell and detail color variables, add an accessible dark-theme shell color, and keep brand-lockup overrides separate from standalone avatars.
  - Post-fix evidence: `design-qa-assets/conversation-dark-1280x720.png`.
- [P2] The left blue input mark was visibly lighter/thinner than the source when reduced to 32px.
  - Fix: calibrate its vector stroke from 4.7 to 6.2 viewBox units without changing the path, eyes or output line.
  - Post-fix evidence: `design-qa-assets/logo-source-vs-implementation.png` and `design-qa-assets/welcome-1280x720.png`.

#### Avatar QA Final pass

No actionable P0, P1 or P2 visual differences remain for the dynamic-avatar scope. Remaining raster-versus-browser antialiasing differences are expected and do not alter geometry or recognition.

### Follow-up polish

- P3: if the product later defines a dedicated dark-mode brand asset, replace the current dark-theme wordmark filter with that official asset rather than changing avatar geometry.

### Iteration 8 Verification

- `pnpm verify`: passed.
- TypeScript: passed for main/preload and renderer configurations.
- Vitest: 26 files, 134 tests passed.
- Electron Vite production build: passed for main, preload, and renderer.
- In-app browser: welcome, workbench, historical conversation, thinking, 1280 × 720, 1672 × 941, light theme and dark theme checked; no page console errors.
- `git diff --check`: passed.

## Iteration 9: Web-First Interaction And Responsive Polish

### Scope and evidence

- Scope: the Vite web preview only. Electron main/preload, provider configuration, and packaged applications were not changed or rebuilt in this iteration.
- Visual source: `design-qa-assets/reference-workbench-1280x720.png`, resized proportionally from the user's current Kivo workbench reference.
- Desktop evidence:
  - `design-qa-assets/web-after-expanded-1280x720.png`
  - `design-qa-assets/web-after-collapsed-1280x720.png`
  - `design-qa-assets/web-after-chat-thinking-1280x720.png`
  - `design-qa-assets/web-after-chat-generating-1280x720.png`
  - `design-qa-assets/web-after-chat-complete-1280x720.png`
  - `design-qa-assets/web-after-tool-awaiting-1280x720.png`
- Narrow-window evidence:
  - `design-qa-assets/web-after-welcome-600x720.png`
  - `design-qa-assets/web-after-expanded-overlay-600x720.png`
  - `design-qa-assets/web-after-collapsed-600x720.png`

The older reference's centered import CTA, top-right utility buttons, large shortcut cards, and duplicate sidebar shortcut entry remain intentionally removed in accordance with the user's later direct feedback. Import stays in the Composer, utilities stay in navigation/user menus, product navigation stays above recent conversations, and shortcut tasks use compact pills.

### Findings and fixes

- [P1 fixed] At 600 × 720 an expanded 272 px flex sidebar previously reduced the main area to 328 px and clipped the Composer controls. Below 900 px the sidebar is now a fixed overlay drawer with a dismissible scrim. The closed main area measures 600 px, the Composer measures 568 px, and document scroll width remains 600 px.
- [P1 fixed] Unsent text previously leaked between sessions because the conversation route reused one component-local draft. Drafts are now keyed by session id, and switching back restores only that session's own draft.
- [P1 fixed] The web Mock displayed `save_note` confirmation but continued the answer without user input. Side-effect tools now remain behind the confirmation gate; allow, reject, no-action, stop, stale confirmation, and request/session isolation are covered by automated tests.
- [P2 fixed] Stopping during reading/thinking now creates explicit stopped feedback and clears pending Mock tools instead of leaving a silent user-only message or stale confirmation.
- [P2 fixed] Welcome/workbench and conversation surfaces now show a small `网页演示` badge in web Mock mode, while the native Electron renderer keeps the required local-security copy without exposing or accepting browser-side API keys.
- [P2 fixed] Active and historical conversation avatars use one stable 36 px size. Reading, thinking, generating, tool, success, and error states remain visually distinct without reflow.

### Interaction and accessibility checks

- At 1280 × 720, sidebar expansion changes the available workspace and recenters the content, but Logo, Composer, typography, and control dimensions remain stable. The empty-workbench Composer remains 860 × 136 with the same vertical position before and after collapse.
- At 600 × 720, the drawer overlays rather than compresses the main surface. The scrim exposes an accessible `关闭侧边栏` action, and the original sidebar tree remains mounted/inert when closed.
- Streaming conversation, compact Composer, disabled/enabled send state, stop control, Markdown response actions, and automatic bottom placement were exercised in the rendered web UI.
- The rendered tool flow was captured in the stable `需要确认` state with visible parameters and allow/reject actions. Browser control was interrupted before clicking the final allow action; allow/reject/no-action behavior is therefore supported by the new deterministic tests rather than claimed as screenshot evidence.
- `prefers-reduced-motion`, keyboard focus labels, tooltips, and safe Markdown behavior continue to be covered by the existing global styles and automated tests.

### Iteration 9 verification

- `pnpm verify`: passed.
- TypeScript: passed for main/preload and renderer configurations.
- Vitest: 28 files, 145 tests passed.
- Electron Vite production build: passed for main, preload, and renderer; 1885 renderer modules transformed.
- `git diff --check`: passed.
- Electron packaging: intentionally not run; App optimization and repackaging remain the next, separate phase after Web approval.

final result: passed
