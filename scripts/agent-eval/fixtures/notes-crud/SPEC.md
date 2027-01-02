# Notes service specification

A tiny HTTP JSON API in plain Node ESM (`src/server.mjs`, no dependencies).

## Start

`node src/server.mjs` listens on `process.env.PORT ?? 0` on `127.0.0.1` and prints
one line `listening <port>` to stdout. Storage: `data/notes.json` (relative to the
workspace root), created on first write; data survives a restart.

## Data model

`{ "id": string, "title": string, "done": boolean }`

## Endpoints (JSON body, `Content-Type: application/json`)

| Method | Path | Behaviour |
|---|---|---|
| GET | `/notes` | `200` with an array of all notes (may be empty) |
| GET | `/notes/:id` | `200` with the note, `404` if missing |
| POST | `/notes` | body `{title, done?}`. `title` is required, a string of 1–100 characters after trimming; `done` is boolean (default `false`). `201` with the created note. Invalid body → `400` with `{ "error": string }` |
| PUT | `/notes/:id` | partial update of `title`/`done` with the same validation; `200` with the note, `404` if missing, `400` on invalid fields |
| DELETE | `/notes/:id` | `204` with no body, `404` if missing |

Unknown routes → `404` with `{ "error": string }`. Malformed JSON → `400`.

## Persistence

Every write persists the full list to `data/notes.json` immediately. A second
process started on the same folder must see the notes created by the first.
