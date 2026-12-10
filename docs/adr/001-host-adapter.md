# ADR-001: Native Codex adapter around unchanged upstream components
Status: Accepted
Options: injecting the entire Antigravity daemon would misidentify host state; rebuilding only lookalike controls loses behavior. Chosen: keep upstream modules unchanged and integrate through a Codex host adapter and an isolated local service with constrained RPC. Stateful services are separated from renderer components. Existing visual version remains rollback. Cost: upstream interfaces and Codex native contracts require focused tests and version checks.
