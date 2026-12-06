# Security policy

## Supported versions

Security fixes are released for the latest minor version on npm.

## Reporting a vulnerability

Do not open a public issue. Report it privately through GitHub: on the repository page, open
**Security → Report a vulnerability**
([direct link](https://github.com/anhtuank7c/expo-background-geolocation/security/advisories/new)).

Include the affected version, a description of the problem and, if possible, steps to reproduce it.
You will get a reply within 7 days. Once a fix is published, the advisory is made public with credit
to the reporter unless you ask otherwise.

## What this library handles

This is background location software, so the data it touches is sensitive by nature:

- **Location and motion data** are persisted on-device in a SQLite queue and, when `config.url` is
  set, uploaded to **that URL and no other**. The library sends no telemetry and contacts no server
  of the maintainer's. Request headers and the auth token come entirely from the app's config
  (`config.headers`, `config.authorization`).
- **Permissions** are requested through the OS prompts only. The library does not work around a
  denied permission.

Reports about location data being sent anywhere other than the app's configured `url`, about the
persistence queue leaking across apps, or about the config plugin declaring a permission or
background mode the app did not opt into, are in scope and welcome.
