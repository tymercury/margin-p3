# MongoDB Atlas test results

On December 16, 2026, I ran the [Margin integration test](auth.test.js#L136) with a local Express server, two simulated sign-ins and a temporary collection in MongoDB Atlas. Alex and Sam both saved [Google Fonts Knowledge](https://fonts.google.com/knowledge). The test read each stored document directly through the MongoDB driver after each action.

## What changed in the database

| Action | Alex’s note | Alex’s version (`__v`) | Alex’s `deletedAt` (UTC) | Active records |
| --- | --- | ---: | --- | ---: |
| Save both | Keep the narrow title. | 0 | null | 2 |
| Sam tries to edit and remove Alex’s copy | Keep the narrow title. | 0 | null | 2 |
| Alex edits | Try a narrower title. | 1 | null | 2 |
| Alex removes | Try a narrower title. | 2 | 2026-12-16T07:39:59.547Z | 1 |
| Sam tries Undo | Try a narrower title. | 2 | 2026-12-16T07:39:59.547Z | 1 |
| Alex uses Undo | Try a narrower title. | 3 | null | 2 |
| Alex signs back in | Try a narrower title. | 3 | null | 2 |

Sam’s document stayed at version 0 with the note “Check the small captions.” Both documents kept their original IDs. The test compared Sam’s full document at every step and verified that Alex’s preview stayed intact.

## Why I checked the database

When Sam tried to remove Alex’s copy, the [delete route](../app.js#L102-L105) returned HTTP 204. The response gives no count of affected documents. In MongoDB, both documents were unchanged. When Alex removed the same record, the response was also 204, but this time MongoDB stored a date in `deletedAt`. Sam could not undo that removal. Alex’s Undo cleared the date and restored the edited note to the library.

## Reproduce the test

Use Node 24 with the [project setup](../README.md) and run `pnpm run test:db`. The test creates a randomly named collection, queries only that collection and confirms its removal. No live user records are needed. If the database URI is missing, the integration test is skipped.

## Recorded output

All 11 tests passed, including the Atlas integration test. None were skipped. These are the selected test diagnostics from the run. The two identifiers belong to simulated users.

```jsonl
{"action":"Save both","active":2,"rows":[{"ownerId":"test|alex","note":"Keep the narrow title.","__v":0,"deletedAt":null},{"ownerId":"test|sam","note":"Check the small captions.","__v":0,"deletedAt":null}]}
{"action":"Sam tries to edit and remove Alex’s copy","active":2,"rows":[{"ownerId":"test|alex","note":"Keep the narrow title.","__v":0,"deletedAt":null},{"ownerId":"test|sam","note":"Check the small captions.","__v":0,"deletedAt":null}]}
{"action":"Alex edits","active":2,"rows":[{"ownerId":"test|alex","note":"Try a narrower title.","__v":1,"deletedAt":null},{"ownerId":"test|sam","note":"Check the small captions.","__v":0,"deletedAt":null}]}
{"action":"Alex removes","active":1,"rows":[{"ownerId":"test|alex","note":"Try a narrower title.","__v":2,"deletedAt":"2026-12-16T07:39:59.547Z"},{"ownerId":"test|sam","note":"Check the small captions.","__v":0,"deletedAt":null}]}
{"action":"Sam tries Undo","active":1,"rows":[{"ownerId":"test|alex","note":"Try a narrower title.","__v":2,"deletedAt":"2026-12-16T07:39:59.547Z"},{"ownerId":"test|sam","note":"Check the small captions.","__v":0,"deletedAt":null}]}
{"action":"Alex uses Undo","active":2,"rows":[{"ownerId":"test|alex","note":"Try a narrower title.","__v":3,"deletedAt":null},{"ownerId":"test|sam","note":"Check the small captions.","__v":0,"deletedAt":null}]}
{"action":"Alex signs back in","active":2,"rows":[{"ownerId":"test|alex","note":"Try a narrower title.","__v":3,"deletedAt":null},{"ownerId":"test|sam","note":"Check the small captions.","__v":0,"deletedAt":null}]}
```

```text
ℹ Temporary test collection removed.
ℹ tests 11
ℹ pass 11
ℹ fail 0
ℹ skipped 0
```
