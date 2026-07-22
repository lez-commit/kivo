# Prototype Instructions

Run the local server yourself and open the preview in the browser available to this environment. Do not give the user server-start instructions when you can run it.

Before making substantial visual changes, use the Product Design plugin's `get-context` skill when the visual source is unclear or no longer matches the current goal. When the user gives durable prototype-specific design feedback, preferences, or decisions, record them in `AGENTS.md`.

When implementing from a selected generated mock, treat that image as the source of truth for layout, component anatomy, density, spacing, color, typography, visible content, and hierarchy.

## DeskMind / Kivo Decisions

- Treat `codex-clipboard-db1160c5-85f1-4603-b39c-aeef3625fbf7.png` (welcome) and `codex-clipboard-454982e6-041e-44bc-beac-089304da8d01.png` (workbench) as the only visual source of truth. Earlier DeskMind reference images are obsolete.
- Calibrate the main layout pixel-by-pixel at 1672 x 941, then keep all primary controls usable without overlap at 1280 x 720.
- Use React + TypeScript + CSS Modules + Zustand. Keep shared UI and each product domain componentized for later maintenance.
- Keep the expanded sidebar information architecture in this order: brand, new conversation, primary product navigation, recent conversations, user area. The four fixed shortcut tasks belong in the composer launcher; do not duplicate “快捷任务” in primary navigation. Keep the task-detail route reachable from the launcher’s “更多” action.
- Do not restore the old centered “导入资料开始工作” top CTA or the three standalone top-right utility buttons. Import remains in the composer, while theme, help, and settings live in the user menu or primary navigation.
- Keep Kimi-like compact control density. Opening the sidebar may recenter the available workspace, but it must not change the logo, composer, or typography scale. At narrow widths the sidebar is an overlay drawer instead of shrinking the composer.
- Treat `src/renderer/public/brand/kivo-logo.png` as the visual source of truth for the Kivo robot proportions and wordmark. The generated standalone avatar is only a layer-reference because its checkerboard is baked into RGB pixels; never ship it as a transparent asset.
- Keep the Kivo assistant avatar componentized as layered SVG so state motion can target individual parts. Historical messages and sidebar branding stay static, and at most one complex avatar animation may run at a time.
