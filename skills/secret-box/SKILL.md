---
name: secret-box
description: Use when code needs an API key, token, password or other secret value, or the user pastes one, or a .env file is involved. Keeps secret values out of the conversation.
---

# Secret box

The Spine mod redacts secrets and blocks .env access. This skill is the working rule behind it.

1. **Never ask the user to paste a secret.** Ask for the variable **name** only (for example `STRIPE_KEY`).
2. **The user puts the value in `.env` themselves.** Tell them the exact line to add: `STRIPE_KEY=...`. Do not write `.env` yourself; Write, Edit and Read on it are blocked.
3. **Use a placeholder.** In code read the variable (`process.env.STRIPE_KEY`, `os.environ["STRIPE_KEY"]`). In text and plans refer to it as `[secret:STRIPE_KEY]`. If tool output shows `[secret:NAME]` or `[secret:redacted]`, a value was hidden on purpose; do not try to recover it.
4. **Keep `.env` out of git.** Make sure `.gitignore` covers it, ship a `.env.example` with names only, and stage files by name. `git add .env`, `git add .` / `-A` / `commit -a` while an un-ignored `.env` exists, and commits with `.env` staged are blocked.
5. **If a block fires, do not work around it** (no renamed copy, no shell wrapper, no `eval`). Fix the cause: ignore the file, unstage it, stage by name.

If the user pasted a real secret anyway, say so once and tell them to rotate it.
