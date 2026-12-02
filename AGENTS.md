# OmniNode LLMOps — Agent Execution Rules

1. **Source of Truth:** Follow doc/ARCHITECTURE.md strictly for paths, filenames, and TypeScript interfaces.
2. **Strict TypeScript:** Zero ny types. Use eadonly, branded IDs, generics, and discriminated unions.
3. **Complete Code Only:** Never leave // TODO or // ... rest of code placeholders.
4. **Styling:** Tailwind CSS only (Obsidian Telemetry dark theme: g-zinc-950, order-zinc-800, 	ext-zinc-100, ont-mono, 	abular-nums). Avoid inline style={{}} except for dynamic chart/Gantt coordinates. Match the Tailwind version already configured in package.json and src/app/globals.css.
5. **Next.js App Router:** Add 'use client'; at the top of any component/hook using React state, Zustand, Dexie, or browser APIs.
6. **Verification:** Always run 
px tsc --noEmit after edits and fix all errors before finishing.
7. **Git Hygiene:** Keep commits clean and conventional (eat(...), chore(...)) with NO AI co-author trailers or attribution lines. Keep responses and final reports concise to save tokens.
