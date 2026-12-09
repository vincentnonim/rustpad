# Security policy

This is a maintained fork of [ekzhang/rustpad](https://github.com/ekzhang/rustpad).

Please report vulnerabilities privately through
[GitHub private vulnerability reporting](https://github.com/vincentnonim/rustpad/security/advisories/new),
not in public issues.

Only the latest image (`ghcr.io/vincentnonim/rustpad:latest` and the most recent
version tag) receives fixes. Dependencies are scanned weekly with osv-scanner.

Rustpad has no authentication: anyone who can reach the server can open and edit
any document whose URL they know. Put it behind an authenticating reverse proxy
if it is not meant to be public.
