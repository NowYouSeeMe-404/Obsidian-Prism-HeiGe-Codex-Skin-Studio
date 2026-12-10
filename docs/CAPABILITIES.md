# Capability evidence — 2026-12-01

Target verified live: Windows Codex Desktop `26.1120.6357.0`, Clyde workstation. Original Prism is pinned at `bf64fdc9ced2e485b60816e334601a565e1e144b`; vendor files remain unchanged. This is an extensive Codex adaptation, not full Antigravity parity.

| Area | Implemented and verified | Boundaries |
| --- | --- | --- |
| Four themes | Obsidian, Warm, Crystal, Alabaster; four distinct native-window palettes; system following, font/radius/glow settings | Original settings layout is replaced by Codex Studio |
| Optical engines | Original motion, prismatic rim, WebGL2 glyph ripple/horizon, smooth caret, conversation aura and visible response block choreography; Codex route/sidebar/disclosure transitions | Codex transitions adapt the original behavior; hidden reasoning is not accessed or translated |
| Companions | Original four-actor rig, pointer physics, stack/dismount, 11 habitats; live four-actor roster and cat-on-clawd tower verified | Effects honor hidden/reduced-motion state; no Antigravity orchestrator state is invented |
| 2D models | Original periodic renderer adapted to the actual 10 native models in a readable grid | No unavailable Gemini models or fictitious model metadata |
| 3D models | Original physical WebGL keyboard, real native slots, accessible list fallback; live nonblank render verified | Original auxiliary/orchestrator pad disabled; at most 30 injected native models |
| Reasoning | Original starfield slider and exact native tiers; live medium→low→medium round trip restored | Current-thread callbacks only; host may temporarily disable selection |
| Context | Original WebGL2 physical water vial using native last-turn usage and actual context limit; live 475,000-token capacity | Unknown data stays unknown; cumulative session tokens never masquerade as context fill |
| Quotas/trends | Native primary/secondary windows, reset times, observed usage history, bounded pace estimate after sufficient samples | Percentages and labels use actual windows; samples reset across host/reset changes; no fabricated timing or model attribution |
| Disabled collection | Telemetry off releases native quota/token leases, pauses widget subscription and stops daemon sampling/history writes | Existing saved observations remain until user clears adapter state |
| Settings | Schema-validated local settings, scene presets, sanitized export/import | Does not reproduce every upstream 47/56-key option or upstream self-update channels |
| Locales | Nine locale IDs/translation targets; original localized components and nine-language workbench labels | New Studio copy is English/Chinese; other locales use English fallback; native host UI is not rewritten |
| Chat/partitions | Native visible-thread workspace, reversible filtering/navigation, durable assignments; backend supports three levels and cycle rejection | Studio creates top-level partitions; full nested project management and native project-menu integration remain absent |
| Translation | Explicitly captured visible message text; off/bilingual/immersive display; Simple JSON or OpenAI Chat Completions endpoint and model | Endpoint required, memory-only credentials, no default third-party upload; not continuous automatic thought/title/tool translation or OS/SOCKS proxy integration |
| Prompt helper | Explicit native draft insertion; no sending | Native `/btw`, `/learn`, `/grill-me` equivalents were not confirmed; workbench offers explicit copy templates rather than pretending native support |
| Code/outline | Sticky code controls, fold/copy, response outline, Alt+↑/↓ navigation; exact DOM restoration and desktop/mobile browser tests | Native content remains the source of truth |
| Diff | Bounded LCS for two explicitly selected local text files and unified patch preview; native Codex review remains available | Does not add upstream Git-backed inline-diff decorations or arbitrary workspace access |
| Files/media | Browser-selected text, image/SVG, audio/video, PDF, bounded tables, fonts and sanitized sandbox HTML; streaming text decoding | 64 MiB file guard and 2 MiB text preview; not upstream unlimited localhost HTTP 206 gateway, URL browser or full large-file tooling |
| Wallpaper | Optional explicitly selected image/video and optional FanRen preset; current user preference restored to Obsidian without wallpaper | FanRen preset embeds its image independently of file selections; status and Disable wallpaper now account for both paths |
| Runtime | Loopback CDP, verified Windows owner checks, top-frame-only bounded RPC, singleton daemon, reconnect/navigation reinjection, safe restore | Unsupported native bundle contract fails closed; stale lock removal requires confirming its owner exited |

## Evidence

`npm test` covers services, native adapter, original engines, model controls, bounded renderer RPC, daemon lifecycle, Studio, telemetry and real Chrome integration. Separate Studio browser checks cover desktop/mobile, all four palettes and axe checks. Independent review reproduced and verified fixes for an idle observer loop, stale renderer cache, ignored toggles and concurrent CDP opening.

Live Windows acceptance (`CodexPrismFullStaging/full-acceptance.json`) verifies distinct theme colors, 10 real models, native reasoning round trip, original 3D render, original WebGL2 vial, four actors/stack, idle generation delta zero and wallpaper off. Screenshots are saved beside that report. Translation transport is tested with controlled fixtures; no real private conversation was sent to an external endpoint.

Remaining boundaries above are deliberate evidence statements, not completed features. Reproducing every Antigravity-specific channel requires additional Codex-specific work and, for network translation, a user-configured provider.

## Antigravity delivery follow-up

Reviewed the later installed source rather than redeploying the earlier test package. The live daemon reports the new smooth-caret and conversation-aura controllers mounted, native models and telemetry connected, four actors and no captured engine errors. The inherited manifest was stale after 13 source/document changes and omitted the added wallpaper asset. Follow-up regenerates it from the actual installation, corrects the preset wallpaper status/disable behavior and preserves the user's no-wallpaper preference. Full test count and native verification are recorded in `FOLLOWUP-2026-12-01.md`.
