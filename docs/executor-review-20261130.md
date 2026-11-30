# Executor prototype review · 2026-11-30

The local application and published Pages application share the same source and demo catalogue.

| Change | Result |
| --- | --- |
| Reached cost, intake or final-output limit | Pause every batch immediately in the simulator; retain queued inputs, completed results and cumulative cost. Saving limits does not restart processing. |
| Explicit executor end | Stop all batch processing permanently and run each batch's existing delivery process using only actual completed results. No additional processing or synthetic result rows. |
| Streaming input | Accept CID input only. CSV remains available in batch mode. Recognized legacy demo inputs migrate to synthetic CIDs without rewriting custom user inputs or reopening completed history. |
| CID source | Distinguish ingestion, batch-output and selected CIDs. Selected CIDs consume their existing data and reject simulated new arrivals. |
| Stage metrics | Keep pass rate and output counts separate. Remove output ratio and processing/queue count columns. |
| Runtime clock | Keep the measured processing clock and explain why it stops during idle waits even when the executor remains running. |
| Duplicate RowKey | Record a blocking batch issue and pause. Single-record isolation and continued processing remain outside this version. |
| Demo scenarios | Replace streaming CSV scenes with selected-CID, duplicate-key and explicit-end demonstrations. Selection prepares a scene; manual Start begins playback. |

The no-input reminder timer scope remains unresolved. Confirmed on 2026-11-30: keep the batch-mode start confirmation dialog; hide only unverified input counts and completion percentages. Show the input source and execution mode, preserve explicit limits, and start only after confirmation.

Validation: 150 model tests, 133 editor tests, lint and TypeScript checks, static build, public-source audit, and browser flows at desktop widths 1440/1920. The browser check covers CID validation, limit pause across reload, explicit continuation, all-batch end/export, duplicate keys and selected-CID admission. This is a local simulation, not production-service acceptance.

Run locally:

```sh
npm ci
npm ci --prefix openhandle
npm run dev -- --hostname 127.0.0.1 --port 3058
```

Open `/hawk/pipeline/executor/?id=phase2-reservoir&example=phase2`. Use the lower-left demo launcher to prepare a scene, then click Start.
