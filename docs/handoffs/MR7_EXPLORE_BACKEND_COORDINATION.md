# MR 7 — CadenceDesk Explore Backend Coordination (Frontend 7A → Cursor)

This note captures the six backend coordination items discovered while designing and verifying Milestone 7A (`feat/v2-explore-7a`) against Cursor's PR #470 (`feat/research-explore-integration`) and `alpha-engine` `feat/research-explore-api`.

No files in Cursor's active working trees (`tp-v2` or `alpha-engine`) were modified by the Explore 7A frontend branch.

### Live Research API + worker E2E verification (`127.0.0.1:8091`)
Explore 7A was verified end-to-end (`select → example → modify & live Compare → live Find relationships → live Import + DELETE cleanup`) against the actual local `alpha-engine` Research API and `research_worker` with zero mocked research responses:
- `GET /research/v1/datasets` → `200` (`37` datasets, `32` eligible).
- `GET /research/v1/datasets/alfred%3ADCOILWTICO/preview` → `200` returning keys `["dataset_id", "n", "preview_rows", "name"]` (`20` rows from Jan 2005 out of `5,938` observations; no `series` field yet). Explore displays the honest scope banner above the chart: `Showing first 20 of 5,938 observations (Jan 3, 2005 – Jan 31, 2005). Full-history chart preview is pending backend support.`
- Starter example `wti_xle_v2` → `200`, accurately rendered as **`Weak` / `Mixed results` (`1 of 6 checks supported`) / `Moved together` / `654`** with percentage-change units (`%`) on stacked tracks.
- Modified comparison inline (`WTI crude oil price` vs `Brent crude oil price`) → live worker job `job_fbf825a3080c` completed (`Strong` / `Historically supported` / `2 of 4 checks supported` / `436`).
- `Find relationships` (`Discover`) → live worker job `job_ce4eba8cc577` completed (`31` grouped data series rows returned).
- Live CSV paste preview + import (`user:verify_temp_series`) → `POST /datasets/preview`, `POST /datasets` (`datasets[0].dataset_id`), `PATCH` friendly title, and preview load all returned `200` (temporary dataset deleted via `DELETE`).
- Zero browser page errors on desktop (`1440×900`) and mobile (`390×844`).

---

## 1. [Functional Requirement] Compact full-history preview series (`alpha-engine/app/research/dataset_browse.py`, `catalog_snapshot.py`)
- **Current state:** `preview_observations()` returns `frame.head(20)` — only the first 20 rows from the beginning of history.
- **Needed:** Add a downsampled full-history series alongside `preview_rows`:
  ```json
  "series": {
    "dates": ["2015-07-01", "..."],
    "values": [56.9, "..."],
    "sampled_every": 14
  }
  ```
  Capped at ~80–120 points (~2 KB per dataset), this keeps Railway Hobby MySQL snapshots tiny while letting the Explore historical chart display the entire timeline on dataset selection.
- **7A frontend posture:** `researchApi.js` already prefers `preview.series` when present and honestly falls back to `preview.preview_rows` with a quiet caption (`Showing first N of M observations.`).

## 2. Discover compact chart deduplication (`alpha-engine/app/research/result_compact.py`)
- **Current state:** Queue mode caps charts at 80 points and rejects payloads over `1.5 MB` (`MAX_RESULT_BYTES`), which protects Railway Hobby. However, `compact_result()` currently stores the same chart array once per `(method, lag)` row (typically 4x per dataset pair), and if the encoded result exceeds `1.5 MB`, it strips **all** charts to `{ dates: [], left: [], right: [], omitted: true }`.
- **Needed:** Deduplicate chart arrays per `(left_dataset_id, right_dataset_id)` pair (or attach the chart only to the primary row per dataset) so Discover results retain compact visual charts well under 1.5 MB.
- **7A frontend posture:** `ExploreChart` handles `chart.omitted === true` gracefully with a calm fallback, and `groupDiscoveryRelationships()` selects one primary row per related dataset.

## 3. Offline & proxy-mode availability (`tp-v2/server/src/routes/researchApi.js`, `queueDatasets.js`)
- **Current state:** Queue mode already keeps catalog snapshots, completed results, and starter examples readable when `worker === 'offline'` and exposes `GET /api/research/status`. Proxy mode returns `503` with `service.worker: 'offline'` when `RESEARCH_URL` is unreachable.
- **Needed:** Confirm proxy mode (and cold queue mode when `catalog_status === 'pending'`) can still serve cached starter examples cleanly when the local research worker is offline rather than returning empty or `503`.
- **7A frontend posture:** Shows a single quiet offline status strip from `service.message` while continuing to load and display any reachable starter examples or catalog snapshot.

## 4. Dataset provenance, publication delay & entity metadata (`dataset_browse.py`, `catalog_eligibility.py`)
- **Current state:** `list_catalog()` returns `dataset_id`, `name`, `frequency`, `transform`, `knowable`, `eligible`, `reason`, and `visibility`, but omits `source`, `last_updated`, `publication_delay`, and available `entities[]` for `entity_required` datasets (such as `wiki_pageviews` or `apewisdom_mentions`).
- **Needed:** Include lightweight display fields (`source`, `unit`, `last_updated`, `publication_delay`, and `entities[]` for `entity_required` series) so Explore can show exact units on single-series dataset charts (e.g., USD/barrel, percent, index level), display accurate provenance without hardcoding catalog metadata, and avoid erroring on multi-entity previews.
- **7A frontend posture:** Renders `source` and `last_updated` automatically whenever returned by `/datasets` or `/datasets/:id`, and omits unavailable fields cleanly rather than inventing values.

## 5. Friendly `title` on `POST /datasets` (`alpha-engine/app/research/import_lifecycle.py`)
- **Current state:** `POST /datasets` enforces slug regex `^[a-z][a-z0-9_]{0,47}$` on `name`, while `PATCH /datasets/:id` updates the human-readable `title`.
- **Needed:** Accept an optional `title` directly on `POST /datasets` so creating a personal dataset with a friendly display name succeeds in a single request and internal slugs stay invisible.
- **7A frontend posture:** `ExploreImportSheet` derives a valid slug from the user's friendly name, calls `POST /datasets`, and issues a follow-up `PATCH /datasets/:id` with `{ title }` whenever the friendly name differs from the slug.

## 6. Proxy-mode `bodyLimit` & consistent `encodeURIComponent` (`tp-v2/server/src/routes/researchApi.js`)
- **Current state:** `researchQueueApi.js` already applies `{ bodyLimit: UPLOAD_BODY_LIMIT }` on upload routes. `researchApi.js` (proxy mode) does not set `bodyLimit` on `POST /datasets/preview`, `POST /datasets`, or `PUT /datasets/:datasetId` (Fastify defaults to 1 MiB, which rejects base64-encoded spreadsheets under the 10 MB cap). Proxy mode also applies `encodeURIComponent` on `:datasetId`, but not on `:jobId`, `:resultId`, `:savedId`, or `:exampleId`.
- **Needed:** Match `researchQueueApi.js` by applying `bodyLimit: UPLOAD_BODY_LIMIT` to proxy upload routes and `encodeURIComponent` to all remaining path parameters.
