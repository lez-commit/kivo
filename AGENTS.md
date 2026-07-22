# Prototype Instructions

Run the local server yourself and open the preview in the browser available to this environment. Do not give the user server-start instructions when you can run it.

Before making substantial visual changes, use the Product Design plugin's `get-context` skill when the visual source is unclear or no longer matches the current goal. When the user gives durable prototype-specific design feedback, preferences, or decisions, record them in `AGENTS.md`.

When implementing from a selected generated mock, treat that image as the source of truth for layout, component anatomy, density, spacing, color, typography, visible content, and hierarchy.

## DeskMind / Kivo Decisions

- Treat `codex-clipboard-db1160c5-85f1-4603-b39c-aeef3625fbf7.png` (welcome) and `codex-clipboard-454982e6-041e-44bc-beac-089304da8d01.png` (workbench) as the only visual source of truth. Earlier DeskMind reference images are obsolete.
- Calibrate the main layout pixel-by-pixel at 1672 x 941, then keep all primary controls usable without overlap at 1280 x 720.
- Use React + TypeScript + CSS Modules + Zustand. Keep shared UI and each product domain componentized for later maintenance.
- Keep the expanded sidebar information architecture in this order: brand, new conversation, primary product navigation, recent conversations, user area. The four fixed shortcut tasks belong in the composer launcher; do not duplicate “快捷任务” in primary navigation. Keep the task-detail route reachable from the launcher’s “更多” action.
