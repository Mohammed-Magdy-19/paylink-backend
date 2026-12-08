# Architecture Decision Record

Create one ADR in `docs/adr/`. Usage: `/p2-adr <topic>`.

Required topics: (1) architecture style (layered or hexagonal modular monolith, then event-driven evolution), (2) how modules communicate (direct interface calls vs in-process events vs broker), (3) who owns which data. Add: (4) broker choice for Notifications and Reconciliation.

1. Run the grilling interview (grill-with-docs if available) on the topic. One question at a time.
2. Write `docs/adr/NNN-<topic>.md` with: Context, Options (at least 2, each with pros and cons), Decision, Consequences, a "Patterns considered" table taken from plan section 6 (Core, Stretch, Considered, with the reason), and a link to the related NFRs (performance, availability, modifiability).
3. Use only numbers we can measure. Mark guesses as assumptions.
4. Show me the draft and wait for my edits before saving the final version. Caveman style must be OFF.
5. Draft a prompt-log entry (`DRAFT: verdict pending`).