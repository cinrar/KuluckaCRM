---
name: crm-feature-work
description: Plan and implement a CRM feature safely in KuluckaCRM. Use for new modules, workflow changes, UI features, or changes spanning React, Supabase, permissions and tests.
---
# CRM feature workflow

1. Clarify the user outcome and acceptance criteria. Do not invent missing business rules.
2. Inspect analogous existing workflows and identify reusable components/services.
3. Trace data ownership, branch scope, role permissions, database schema, RLS and audit requirements.
4. Produce a short implementation plan listing files, migration needs, risks and tests.
5. Implement the smallest vertical slice. Keep UI, validation, data access and authorization responsibilities separated according to existing project conventions.
6. Add/update tests, including unauthorized and cross-branch cases where relevant.
7. Run typecheck, targeted tests, lint and build as available.
8. Review the diff and report what changed, what was verified, and what remains uncertain.

Never bypass RLS, write to legacy read-only data paths, weaken finance invariants, or claim unrun checks passed.
