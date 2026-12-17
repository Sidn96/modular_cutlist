# 0009 — Server-side sessions in an HttpOnly cookie, not JWTs

Status: accepted (2026-12-16)

Sessions must be revocable immediately (member removed, password reset). The cookie holds a random token; the database stores its SHA-256. SameSite=Lax plus a required custom header (`x-panelura-csrf: 1`) on unsafe requests defends against CSRF. Passwords use argon2id.
