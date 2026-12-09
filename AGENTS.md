---
description: CallInfraPortal (TelOps) architectural invariants, provisioning rules, and settings persistence constraints.
---

# CallInfraPortal (TelOps) Project Rules

## UI & Interaction Invariants
- **Draggable modals**: Every modal popup must preserve `.modal-header` drag support (`frontend/src/utils/modalDrag.ts`) and backdrop/Escape safety behavior.
- **Theme persistence**: Keep light/dark and UI theme preferences stored per browser origin in `localStorage` (do not migrate theme preference to per-account DB storage).
- **Zero filler copy & Progressive Disclosure**: Follow concise, state/count-first labeling and hide optional/advanced controls behind toggles or modals.

## Provisioning & Session Invariants
- **Non-blocking duplicate handling**: In multi-step batch provisioning (`UnifiedProvisionPage` and related sections), never hard-block execution on duplicate items. Notify clearly, skip duplicates, execute only new targets, and carry all entered values (including skipped duplicates) forward into downstream steps (AP, Recsee, STT).
- **Global auto-logout & CCP exemption**: Idle auto-logout is governed by the admin-wide global policy (`security.session`). Live monitoring views (CCP tab, standalone CCP widget `?mode=ccp-widget`, and Always-on-Top PiP) must always remain exempt from idle auto-logout while keeping the session token alive.

## Backend Persistence & Frontend Memoization Constraints
- **`portal_settings` key isolation**: `PUT /api/settings` replaces keys such as `ap.config` wholesale. Always store independent feature configs (e.g., `ap.registry`, `security.session`, `unused.policy`) under dedicated `setting_key` entries so general settings saves never overwrite them.
- **Stable default array props**: Never use inline `= []` default props inside React components when passed to `useEffect` dependencies; hoist a module-level constant array instead.
