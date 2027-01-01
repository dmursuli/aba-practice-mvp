# Historical behavior measurement review

Only an administrator authorized for the agency and the specific case should perform this review. Use an approved, existing read-only snapshot and the original source files in a restricted environment. Keep the review in memory. Do not run the application, log in through its API, stage imports, update records, roll back batches or export clinical data. Application requests can create audit entries or perform initialization writes.

## Compare one behavior at a time

1. Scope the snapshot to one authorized client and behavior ID. Look up the behavior in the client's behavior catalog. Use a case-local alias for the behavior in the review output. Never match by name alone.
2. Inspect the matching entries in `sessions[].behaviors[]`. Record the service date and declarations `historicalImportMeasurementType`, `measurementType` and `dataCollectionType` separately. For imported rows join `historicalImportBatchId` to `historicalImportBatches[].id`. Verify client, category, batch status and selected reference. Inspect the batch measurement and any `historicalImportMeasurementHeader` on the current entry. A replacement may belong to a different batch than the original.
3. Verify the original CSV or collection sheet belongs to this batch and behavior using authorized source documentation. Match dates and row identity. If several observations could match, mark the match ambiguous. Import row IDs are generated identifiers, not CSV line numbers. A current entry's saved header is normalized and may be absent on older imports.
4. Compare explicit units, treating Frequency, Count and Occurrences as equivalent, and Percentage, Percent and % as equivalent. Keep Duration and Rate separate. Value, Data and behavior names do not establish a unit. The storage field `frequency` holds several measures. Its name, numeric magnitude, graph label and calculated baseline cannot establish original intent.

## Findings

Display one row per observation in the restricted review. Use only the behavior alias, service date, stored observation classification, batch classification, source evidence and finding. Omit patient names, record IDs, notes, raw measurements and file names.

| Behavior alias | Service date | Stored type | Batch type | Source evidence | Finding |
| --- | --- | --- | --- | --- | --- |
| B1 | 2024-01-05 | Percentage | Percentage | Verified Frequency column | Confirmed source conflict |
| B2 | 2024-01-06 | Frequency | Percentage | Unavailable | Conflicting declarations, intent unknown |
| B3 | 2024-01-07 | Percentage | Percentage | Value only | Ambiguous, original unit unavailable |
| B4 | 2024-01-08 | Percentage | Percentage | Verified Percentage column | Consistent |

Examples are synthetic. Use **confirmed source conflict** only for a reliable source match with contradictory explicit units. When only stored declarations disagree, identify which ones conflict and leave clinical intent unresolved. When source information is missing, say so even if stored declarations agree. End the review without changes. Any correction requires separate clinical review and authorization.
